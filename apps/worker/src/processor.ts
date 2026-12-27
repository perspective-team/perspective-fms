/**
 * Prosesor worker: telemetri mentah + event ops jadi data turunan (status jam kerja, zona, ritase,
 * overspeed, idle, BBM, offline, breakdown, isi ulang) dan event UI. Semua penulisan DB lewat DbWriter.
 */
import type { Db, OpenSessionRow } from '@fms/db'
import {
  closeSimSession,
  closeUrgentIfTargetMet,
  insertAlert,
  insertAlertOnce,
  insertBreakdown,
  isShiftClosed,
  latestOpenBreakdownId,
  lockShift,
  openSessions,
  openSimSession,
  resolveAlertsByRef,
  resolveBreakdown,
  resolveOpenAlerts,
  tabletRitase,
  tripNear,
} from '@fms/db'
import {
  type CycleRecord,
  engineSecondsBetween,
  type FuelLevelState,
  fmtSpeed,
  fuelLevelView,
  type Interpretation,
  OVERSPEED_LABEL,
  type OverspeedEvent,
  READY_REASON,
  refuelDeviationPct,
  shiftAt,
  shiftByDate,
  smoothFuelLevel,
  statusAfterRepair,
} from '@fms/domain'
import type {
  AlertLite,
  OpsEvent,
  SessionSummary,
  SimCommand,
  TelemetryV1,
  UiEvent,
  UnitActivity,
  UnitLite,
  UnitLive,
  UnitStatus,
} from '@fms/shared'
import { isHauler, type SiteChannels } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import {
  type Ctx,
  defaultMaterialCode,
  type FleetInfo,
  payloadFor,
  reloadGeofences,
  reloadMaterials,
  reloadRoads,
  reloadRules,
  reloadUnits,
  type UnitInfo,
} from './context'
import { resetTargetShift } from './kpi'
import { applySessionEvent, loggedInOperator, NO_OPERATOR_REASON } from './sessions'
import { loadScheduleIntoProcess } from './shift-schedule'
import type { DbWriter } from './writer'

/** Unit dianggap berjalan (bukan geser posisi parkir) di atas kecepatan ini, terus-menerus selama ini. */
const STANDBY_MOVE_KMH = 5
const STANDBY_MOVE_MS = 60_000

const shiftKey = (s: { shiftDate: string; code: string }) => `${s.shiftDate}:${s.code}`

export type LiveUnit = {
  id: string
  lon: number
  lat: number
  spd: number
  hdg: number
  ign: boolean
  payload: number | null
  fuelLph: number | null
  fuelTotal: number | null
  /** level tangki dari sensor, sudah dihaluskan; opsional supaya snapshot lama tetap aman */
  fuelLevel?: FuelLevelState
  hm: number | null
  activity: UnitActivity | null
  loaded: boolean
  zones: string[]
  limit: number | null
  ovs: boolean
  /** status yang diset operator/dispatcher (dasar) */
  opStatus: UnitStatus
  opReason: string | null
  opSource: 'auto' | 'tablet' | 'dispatcher'
  /** status efektif (yang tercatat di unit_state_log) */
  status: UnitStatus
  reason: string | null
  since: number
  lastTs: number
  lastSavedTs: number
  offline: boolean
  logShiftKey: string
  /** ada interval terbuka di unit_state_log */
  hasOpenLog: boolean
  rit: number
  ritShiftKey: string
  idleAlertAt: number
  tamperAlertAt: number
  /** alert terakhir keluar area buang bermuatan (C-2); opsional supaya snapshot lama tetap aman */
  leftLoadedAlertAt?: number
  /** alert fatigue terakhir per tingkat dashcam (D-16); mengantuk tidak tertahan oleh tanda lelah sebelumnya */
  fatigueAlertAt?: Partial<Record<'drowsy' | 'fatigue', number>>
  totalAtLastRefuel: number | null
  lastCycleId: number | null
  /** sejak kapan operator/dispatcher menyatakan unit bertugas (operating) */
  opSince: number
  /** control room terakhir mengubah status atau menyelesaikan breakdown; opsional supaya snapshot lama tetap aman */
  controlAt?: number
  /** operator yang login di tablet (menimpa roster default) */
  sessionOperatorId?: string | null
  /** unit ditahan tanpa operator (sesi ditutup): `operatorFor` null sampai login baru atau demo reset */
  noOperator?: boolean
  /** operator simulasi yang sedang login (sesi sim terbuka) */
  simOperatorId?: string | null
  /** shift saat operator simulasi login: di luar shift itu atribusi kembali ke roster */
  simShiftKey?: string
  /** Standby dari control room tapi unit bergerak: sejak kapan, dan sudah diberi alert atau belum */
  standbyMoveSince?: number
  standbyMoveAlerted?: boolean
  /** detik mesin hidup selama breakdown terbuka (ditulis ke breakdown.engine_seconds saat selesai) */
  bdEngineS?: number
}

type OpenLog = {
  unitId: string
  status: UnitStatus
  reasonCode: string | null
  activity: UnitActivity | null
  startedAt: Date
  shiftDate: string
  shiftCode: string
  source: string
}

export type ProcessorState = {
  units: LiveUnit[]
  interpreter: Record<string, unknown>
  /** kunci event ops yang sudah diproses (idempotensi saat simulator/worker restart) */
  seenOps?: string[]
}

const SEEN_OPS_MAX = 5000
/** Payload terukur minimal (ton/BCM) supaya truk dianggap bermuatan; di bawahnya sisa material / drift sensor. */
const PAYLOAD_LOADED_MIN = 1
/** Jeda minimal antar alert sejenis per unit (keluar area buang bermuatan, fatigue). */
const ALERT_COOLDOWN_MS = 10 * 60_000

/**
 * Pembeda isi event untuk kunci dedupe. ts dari jam sim (detik bulat, tetap saat dijeda), jadi dua event
 * beda di detik yang sama (mis. cuaca hujan lalu cerah) jangan dianggap kembar (#49).
 */
export function opsDedupeExtra(e: OpsEvent): string {
  switch (e.type) {
    case 'status_set':
      return `${e.status}:${e.reasonCode}:${e.eventId ?? ''}`
    case 'breakdown_updated':
      return e.status
    case 'sim_operator_session':
      return `${e.action}:${e.operatorId}`
    case 'operator_session':
      return `${e.operatorId}:${e.hold ?? false}:${e.sessionId}`
    case 'order_acked':
    case 'order_created':
    case 'order_cancelled':
      return String(e.orderId)
    case 'weather_changed':
      return e.condition
    case 'fleet_assigned':
      return String(e.fleetId)
    case 'fleet_changed':
      return `${e.fleetId}:${e.active}`
    case 'session_hm_filled':
      return String(e.sessionId)
    default:
      return ''
  }
}
/** event muat ulang / evaluasi: idempoten, tidak lewat dedupe */
const RELOAD_OPS = new Set<OpsEvent['type']>([
  'shift_schedule_changed',
  'materials_changed',
  'units_changed',
  'cycles_corrected',
  'fleet_changed',
  'geofence_changed',
  'road_changed',
  'rules_changed',
  'demo_reset',
  'suggestion_evaluate',
])

export class Processor {
  readonly units = new Map<string, LiveUnit>()
  /** jam simulasi terakhir yang terlihat (dari telemetri/ops) */
  now = 0
  /** event UI hanya dipublikasikan saat sudah mengejar (bukan saat memproses buffer warm-up) */
  live = false
  /** dispatch (perintah & saran), dipasang dari main */
  dispatch: import('./dispatch').Dispatch | null = null
  private seenOps = new Set<string>()

  constructor(
    private readonly ctx: Ctx,
    private readonly sql: Db,
    private readonly redis: Redis,
    private readonly writer: DbWriter,
    private readonly opts: {
      channels: SiteChannels
      saveIntervalS: number
      log?: { error: (obj: object, msg: string) => void }
    },
  ) {}

  // ---------------------------------------------------------------- state

  async init(saved: ProcessorState | null) {
    const openBy = await this.openLogs()
    const savedBy = new Map((saved?.units ?? []).map((u) => [u.id, u]))
    for (const info of this.ctx.units.values()) {
      const o = openBy.get(info.id)
      const base: LiveUnit = savedBy.get(info.id) ?? this.freshUnit(info, o)
      base.hasOpenLog = !!o
      this.units.set(info.id, base)
    }
    // operator sim yang sedang login (snapshot lama tanpa field ini): dari sesi sim terbuka di DB
    if ([...this.units.values()].some((u) => u.simOperatorId === undefined)) {
      for (const s of await openSessions(this.sql, { source: 'sim' })) {
        const u = this.units.get(s.unitId)
        if (u && u.simOperatorId === undefined) u.simOperatorId = s.operatorId
      }
      for (const u of this.units.values()) u.simOperatorId ??= null
    }
    if (saved?.interpreter) this.ctx.interpreter.restore(saved.interpreter)
    this.seenOps = new Set(saved?.seenOps ?? [])
    this.now = Math.max(0, ...[...this.units.values()].map((u) => u.lastTs))
  }

  /** Interval status yang masih terbuka per unit. */
  private async openLogs() {
    const open = await this.sql<OpenLog[]>`
      SELECT unit_id, status, reason_code, activity, started_at, shift_date, shift_code, source
      FROM unit_state_log WHERE ended_at IS NULL`
    return new Map(open.map((o) => [o.unitId, o]))
  }

  /** Unit di Master Data berubah: daftar unit dimuat ulang, unit baru langsung punya state (#24). */
  private async reloadUnits() {
    const offsets = new Map([...this.ctx.units.values()].map((i) => [i.id, i.hmOffset ?? 0]))
    await reloadUnits(this.sql, this.ctx)
    // HM yang tampil ikut bergeser sekarang juga: unit yang diam tidak menunggu telemetri berikutnya, dan koreksi
    // kedua tidak dihitung dari angka lama
    for (const info of this.ctx.units.values()) {
      const u = this.units.get(info.id)
      const shift = (info.hmOffset ?? 0) - (offsets.get(info.id) ?? info.hmOffset ?? 0)
      if (u?.hm != null && shift !== 0) u.hm += shift
    }
    const added = [...this.ctx.units.values()].filter((info) => !this.units.has(info.id))
    if (added.length === 0) return
    const openBy = await this.openLogs()
    for (const info of added) {
      const o = openBy.get(info.id)
      const u = this.freshUnit(info, o)
      u.hasOpenLog = !!o
      u.simOperatorId = null
      this.units.set(info.id, u)
    }
  }

  /** State awal unit tanpa snapshot: dari interval status terbuka di DB, kalau tidak dari status awal master. */
  private freshUnit(info: UnitInfo, o: OpenLog | undefined): LiveUnit {
    return {
      id: info.id,
      lon: 0,
      lat: 0,
      spd: 0,
      hdg: 0,
      ign: false,
      payload: null,
      fuelLph: null,
      fuelTotal: null,
      hm: null,
      activity: o?.activity ?? null,
      loaded: false,
      zones: [],
      limit: null,
      ovs: false,
      opStatus: (o && o.status !== 'offline' && o.status !== 'delay'
        ? o.status
        : info.initialStatus) as UnitStatus,
      opReason: o && o.status !== 'offline' && o.status !== 'delay' ? o.reasonCode : info.initialReason,
      opSource: 'auto',
      status: (o?.status ?? info.initialStatus) as UnitStatus,
      reason: o?.reasonCode ?? info.initialReason,
      since: o?.startedAt.getTime() ?? 0,
      lastTs: 0,
      lastSavedTs: 0,
      offline: o?.status === 'offline',
      logShiftKey: o ? `${o.shiftDate}:${o.shiftCode}` : '',
      hasOpenLog: !!o,
      rit: 0,
      ritShiftKey: '',
      idleAlertAt: 0,
      tamperAlertAt: 0,
      totalAtLastRefuel: null,
      lastCycleId: null,
      opSince: o?.startedAt.getTime() ?? 0,
    }
  }

  snapshot(): ProcessorState {
    return {
      units: [...this.units.values()],
      interpreter: this.ctx.interpreter.snapshot(),
      seenOps: [...this.seenOps],
    }
  }

  private operatorFor(id: string, ts: number): string | null {
    const live = this.units.get(id)
    if (live?.noOperator) return null
    if (live?.sessionOperatorId) return live.sessionOperatorId
    const info = this.ctx.units.get(id)
    if (!info) return null
    const shift = shiftAt(new Date(ts))
    // operator tiruan yang dipilih control room bisa beda dari roster
    if (live?.simOperatorId && live.simShiftKey === shiftKey(shift)) return live.simOperatorId
    return info.roster[shift.code === 'DS' ? 'A' : 'B']
  }

  // ---------------------------------------------------------- publikasi

  publish(ev: UiEvent, unitId?: string) {
    if (!this.live) return
    const payload = JSON.stringify(ev)
    void this.redis.publish(this.opts.channels.uiEvents, payload)
    if (unitId) void this.redis.publish(this.opts.channels.uiUnit(unitId), payload)
  }

  /** `once`: alert tanpa tabel event sendiri, replay batch tidak menggandakan (`insertAlertOnce`). */
  private alert(input: Parameters<typeof insertAlert>[1], once = false) {
    this.writer.enqueue('alert', async (sql) => {
      const a = once ? await insertAlertOnce(sql, input) : await insertAlert(sql, input)
      if (a) this.publish({ type: 'alert', data: a }, a.unitId ?? undefined)
    })
  }

  private publishAlertUpdates(list: AlertLite[]) {
    for (const a of list) this.publish({ type: 'alert_updated', data: a }, a.unitId ?? undefined)
  }

  // ------------------------------------------------------- status jam kerja

  private effective(u: LiveUnit, auto: { status: UnitStatus; reason: string | null }) {
    if (u.offline) return { status: 'offline' as UnitStatus, reason: null }
    if (u.opStatus === 'operating') return auto
    return { status: u.opStatus, reason: u.opReason }
  }

  /** Catat perubahan status/aktivitas: tutup interval lama, buka yang baru (dipotong di batas shift). */
  private transition(
    u: LiveUnit,
    ts: number,
    status: UnitStatus,
    reason: string | null,
    activity: UnitActivity | null,
    source: LiveUnit['opSource'],
  ) {
    const at = Math.max(ts, u.since)
    const shift = shiftAt(new Date(at))
    const key = `${shift.shiftDate}:${shift.code}`
    if (
      u.hasOpenLog &&
      u.status === status &&
      u.reason === reason &&
      u.activity === activity &&
      u.logShiftKey === key
    )
      return
    u.status = status
    u.reason = reason
    u.activity = activity
    u.since = at
    u.logShiftKey = key
    const opId = this.operatorFor(u.id, at)
    const hadOpen = u.hasOpenLog
    u.hasOpenLog = true
    const unitId = u.id
    // tutup + buka dalam satu transaksi. Idempoten (replay setelah crash, #5): yang ditutup cuma interval yang mulai
    // sebelum `at`; interval di detik yang sama (dua perubahan sekaligus, atau replay) ditimpa, bukan baris kembar.
    this.writer.enqueue('state', async (sql) => {
      await sql.begin(async (tx) => {
        if (hadOpen) {
          await tx`UPDATE unit_state_log SET ended_at = ${new Date(at)}
                   WHERE unit_id = ${unitId} AND ended_at IS NULL AND started_at < ${new Date(at)}`
        }
        await tx`
          INSERT INTO unit_state_log (unit_id, status, activity, reason_code, started_at, source, operator_id, shift_date, shift_code)
          VALUES (${unitId}, ${status}, ${activity}, ${reason}, ${new Date(at)}, ${source}, ${opId}, ${shift.shiftDate}, ${shift.code})
          ON CONFLICT (unit_id, started_at) DO UPDATE SET status = EXCLUDED.status, activity = EXCLUDED.activity,
            reason_code = EXCLUDED.reason_code, source = EXCLUDED.source, operator_id = EXCLUDED.operator_id`
      })
    })
  }

  /** Potong interval di batas shift walau status tidak berubah. */
  private splitAtShift(u: LiveUnit, ts: number) {
    if (!u.hasOpenLog) return
    // sampel lebih tua dari interval yang terbuka (jam mundur): jangan pernah potong shift ke belakang
    const s = shiftAt(new Date(Math.max(ts, u.since)))
    const key = `${s.shiftDate}:${s.code}`
    if (u.logShiftKey && key !== u.logShiftKey) {
      const boundary = s.start.getTime()
      const { status, reason, activity } = u
      u.logShiftKey = ''
      u.status = '' as UnitStatus // paksa transisi
      // Operasi/Delay otomatis tetap `auto`, sama dengan transisi biasa: ganti shift bukan perubahan oleh orang
      this.transition(u, boundary, status, reason, activity, u.opStatus === 'operating' ? 'auto' : u.opSource)
    }
  }

  // ----------------------------------------------------------- telemetri

  handleTelemetry(raw: TelemetryV1) {
    const u = this.units.get(raw.unitId)
    const info = this.ctx.units.get(raw.unitId)
    if (!u || !info) return
    // tanpa fix GPS posisi tidak bisa dipercaya (sering 0,0): pakai posisi terakhir, sensor lain tetap dihitung (#25)
    const t = raw.gpsFix === 'none' && u.lastTs > 0 ? { ...raw, lon: u.lon, lat: u.lat } : raw
    const fleet = info.fleetId ? this.ctx.fleets.get(info.fleetId) : undefined
    const r = this.ctx.interpreter.process(t, {
      id: t.unitId,
      cls: info.cls,
      fleetId: info.fleetId,
      opStatus: u.opStatus,
      // titik buang khusus truk (Assign) menggantikan titik buang fleet
      targets: fleet
        ? {
            loadGeofenceId: fleet.loadGeofenceId,
            dumpGeofenceId: info.dumpGeofenceId ?? fleet.dumpGeofenceId,
          }
        : undefined,
    })
    if (!r) return
    const ts = r.ts
    if (ts > this.now) this.now = ts

    // data kembali setelah offline (buffer device ikut masuk)
    if (u.offline) {
      u.offline = false
      this.writer.enqueue('offline-resolve', async (sql) => {
        this.publishAlertUpdates(
          await resolveOpenAlerts(sql, u.id, 'offline', new Date(ts), 'Data kembali masuk'),
        )
      })
    }

    u.lon = t.lon
    u.lat = t.lat
    u.spd = t.speedKmh
    u.hdg = t.headingDeg
    u.ign = t.ignition
    u.payload = t.payload ?? (r.loaded ? u.payload : null)
    const hm = t.hm != null ? t.hm + (info.hmOffset ?? 0) : null
    u.hm = hm ?? u.hm
    u.zones = r.zones.map((z) => z.id)
    u.limit = r.limitKmh
    u.ovs = r.overspeedActive
    // sensor payload (PLM / timbangan) lebih dipercaya dari logika geofence kalau sampel membawanya (F-7)
    const sensorLoaded = t.payload != null ? t.payload >= PAYLOAD_LOADED_MIN : null
    u.loaded = sensorLoaded ?? r.loaded
    // Next to dump berlaku di muat selesai berikutnya (kosong jadi bermuatan), Dumping langsung yang tersisa batal
    if (isHauler(info.cls)) this.dispatch?.onLoadState(u.id, u.loaded, ts, r.loaded)
    if (t.fuelInLph != null && t.fuelOutLph != null) u.fuelLph = Math.max(0, t.fuelInLph - t.fuelOutLph)
    if (t.fuelTotalL != null) u.fuelTotal = t.fuelTotalL
    const tankL = info.specs.tank_l
    if (t.fuelLevelL != null && tankL) u.fuelLevel = smoothFuelLevel(u.fuelLevel, t.fuelLevelL, ts, tankL)
    if (u.opStatus === 'breakdown') this.addBreakdownEngine(u, engineSecondsBetween(u.lastTs, ts, t.ignition))
    u.lastTs = ts

    this.splitAtShift(u, ts)
    // tiba di tujuan perintah go_to/follow_route: Standby menunggu perintah (worker yang menentukan, bukan simulator)
    if (u.opStatus !== 'breakdown' && this.dispatch?.onPosition(u.id, r.xy, t.speedKmh, ts)) {
      u.opStatus = 'standby'
      u.opReason = READY_REASON
      u.opSource = 'auto'
    }
    const eff = this.effective(u, r.autoStatus)
    this.transition(
      u,
      ts,
      eff.status,
      eff.reason,
      r.activity,
      u.opStatus === 'operating' ? 'auto' : u.opSource,
    )

    // jejak GPS tiap N detik
    if (ts - u.lastSavedTs >= this.opts.saveIntervalS * 1000) {
      u.lastSavedTs = ts
      this.writer.addTelemetry({
        unitId: t.unitId,
        ts: new Date(ts),
        lon: t.lon,
        lat: t.lat,
        speedKmh: t.speedKmh,
        headingDeg: t.headingDeg,
        ignition: t.ignition,
        fuelInLph: t.fuelInLph ?? null,
        fuelOutLph: t.fuelOutLph ?? null,
        fuelTotalL: t.fuelTotalL ?? null,
        payload: t.payload ?? null,
        hm,
      })
    }
    if (r.fuel) this.writer.addFuel(t.unitId, r.fuel.hourStart, r.fuel)

    this.handleZones(u, r)
    if (r.cycle) this.handleCycle(u, r.cycle, ts, sensorLoaded)
    if (r.cycleClose) {
      const close = r.cycleClose
      this.writer.enqueue('cycle-close', async (sql) => {
        if (!u.lastCycleId) return
        await sql`UPDATE cycle SET cycle_end_at = ${new Date(close.cycleEndAt)}, return_s = ${close.returnS},
                    total_s = ${close.totalS}, distance_empty_m = ${close.distanceEmptyM}
                  WHERE id = ${u.lastCycleId} AND cycle_end_at IS NULL`
      })
    }
    if (r.overspeed) this.handleOverspeed(u, r.overspeed)
    if (r.leftLoaded && r.leftLoaded.exitedAt - (u.leftLoadedAlertAt ?? 0) > ALERT_COOLDOWN_MS) {
      // keluar-masuk batas area berulang (antri di tepi) cukup satu alert per 10 menit
      u.leftLoadedAlertAt = r.leftLoaded.exitedAt
      const g = this.ctx.geofences.get(r.leftLoaded.dumpGeofenceId)
      this.alert(
        {
          type: 'left_dump_loaded',
          severity: 'warning',
          unitId: u.id,
          title: `${u.id} keluar ${g?.name ?? r.leftLoaded.dumpGeofenceId} masih bermuatan`,
          message:
            'Truk masuk area buang lalu keluar sebelum selesai buang. Hubungi operator dan pastikan muatan dibuang di area yang benar.',
          locationLabel: g?.name ?? null,
          lon: t.lon,
          lat: t.lat,
          targetRoles: ['dispatcher'],
          createdAt: new Date(r.leftLoaded.exitedAt),
          payload: {
            geofenceId: r.leftLoaded.dumpGeofenceId,
            dwellS: r.leftLoaded.dwellS,
            operatorId: this.operatorFor(u.id, ts),
          },
        },
        true,
      )
    }
    this.checkStandbyMoving(u, t.speedKmh, ts)
    if (t.dms) this.handleDms(u, t.dms, t.lon, t.lat, ts)
    // idle hanya berarti kalau unit memang bertugas sejak sebelum idle mulai
    if (
      r.idle?.kind === 'idle_start' &&
      u.opStatus === 'operating' &&
      r.idle.since >= u.opSince &&
      ts - u.idleAlertAt > 3_600_000
    ) {
      u.idleAlertAt = ts
      const loc = this.ctx.locator.describe(t.lon, t.lat)
      this.alert({
        type: 'idle',
        severity: 'info',
        unitId: u.id,
        title: `${u.id} idle lebih dari ${this.ctx.rules.idle.min_minutes} menit`,
        message:
          'Mesin hidup tanpa bergerak di luar area kerja. Fuel terbuang selama idle tercatat di laporan Fuel.',
        locationLabel: loc.label,
        lon: t.lon,
        lat: t.lat,
        targetRoles: ['dispatcher'],
        createdAt: new Date(r.idle.since + this.ctx.rules.idle.min_minutes * 60_000),
      })
    }
    // sensor BBM janggal: aliran balik hampir sama dengan aliran masuk saat unit jelas bekerja
    if (
      t.fuelInLph != null &&
      t.fuelOutLph != null &&
      t.speedKmh > 5 &&
      t.fuelInLph > 5 &&
      t.fuelOutLph >= t.fuelInLph * this.ctx.cfg.rules.fuel.tamper_return_ratio &&
      ts - u.tamperAlertAt > 3_600_000
    ) {
      u.tamperAlertAt = ts
      this.alert({
        type: 'fuel_anomaly',
        severity: 'warning',
        unitId: u.id,
        title: `Sensor fuel ${u.id} janggal`,
        message:
          'Aliran balik hampir sama dengan aliran masuk saat unit bekerja. Cek flow meter, kemungkinan dimanipulasi.',
        targetRoles: ['dispatcher', 'maintenance'],
        createdAt: new Date(ts),
        lon: t.lon,
        lat: t.lat,
      })
    }
  }

  /** Event dashcam (DMS) jadi alert fatigue atas nama operator yang login di unit (Safety > Fatigue operator). */
  private handleDms(u: LiveUnit, level: 'drowsy' | 'fatigue', lon: number, lat: number, ts: number) {
    const last = u.fatigueAlertAt?.[level] ?? 0
    if (ts - last <= ALERT_COOLDOWN_MS) return
    u.fatigueAlertAt = { ...u.fatigueAlertAt, [level]: ts }
    const drowsy = level === 'drowsy'
    this.alert(
      {
        type: 'fatigue',
        severity: drowsy ? 'critical' : 'warning',
        unitId: u.id,
        title: `Fatigue operator ${u.id}`,
        message: drowsy
          ? 'Dashcam mendeteksi operator mengantuk (mata menutup). Hubungi operator lewat radio, minta berhenti di tempat aman dan istirahat.'
          : 'Dashcam mendeteksi tanda lelah (sering menguap). Hubungi operator dan pantau, jadwalkan istirahat kalau berulang.',
        locationLabel: this.ctx.locator.describe(lon, lat).label,
        lon,
        lat,
        targetRoles: ['safety', 'dispatcher'],
        createdAt: new Date(ts),
        payload: { level, operatorId: this.operatorFor(u.id, ts) },
      },
      true,
    )
  }

  private handleZones(u: LiveUnit, r: Interpretation) {
    for (const ex of r.exited) {
      const g = ex.geofence
      this.writer.enqueue('geofence-event', async (sql) => {
        await sql`INSERT INTO geofence_event (unit_id, geofence_id, entered_at, exited_at, dwell_s, max_speed_kmh)
                  VALUES (${u.id}, ${g.id}, ${new Date(ex.enteredAt)}, ${new Date(ex.exitedAt)},
                          ${Math.round((ex.exitedAt - ex.enteredAt) / 1000)}, ${ex.maxSpeedKmh})
                  ON CONFLICT (unit_id, geofence_id, entered_at) DO NOTHING`
      })
      // kotak destination tidak di-publish (tablet/feed tidak banjir tiap putaran); geofence_event tetap ditulis
      if (g.type !== 'speed_zone' && g.type !== 'destination') {
        this.publish(
          {
            type: 'zone',
            data: { unitId: u.id, geofenceId: g.id, kind: 'exit', ts: new Date(r.ts).toISOString() },
          },
          u.id,
        )
      }
    }
    for (const g of r.entered) {
      const facility = (g.props as { facility?: string } | undefined)?.facility
      if (g.type === 'facility' && facility) this.dispatch?.onFacility(u.id, facility, r.ts)
      if (g.type !== 'speed_zone' && g.type !== 'checkpoint' && g.type !== 'destination') {
        this.publish(
          {
            type: 'zone',
            data: { unitId: u.id, geofenceId: g.id, kind: 'enter', ts: new Date(r.ts).toISOString() },
          },
          u.id,
        )
      }
      if (g.type === 'restricted') {
        const [lon, lat] = this.ctx.proj.toLonLat(r.xy.x, r.xy.y)
        this.alert({
          type: 'geofence_violation',
          severity: 'critical',
          unitId: u.id,
          refTable: 'geofence',
          title: `${u.id} masuk ${g.name}`,
          message: 'Unit masuk area terlarang. Hubungi operator dan arahkan keluar dari area.',
          locationLabel: g.name,
          lon,
          lat,
          targetRoles: this.ctx.cfg.rules.geofence_restricted_alert_roles,
          createdAt: new Date(r.ts),
          payload: { geofenceId: g.id },
        })
      }
    }
  }

  /** Standby dari control room tidak berakhir sendiri: unit yang tetap jalan diberi satu alert per Standby. */
  private checkStandbyMoving(u: LiveUnit, speedKmh: number, ts: number) {
    if (u.opStatus !== 'standby' || u.opSource !== 'dispatcher' || speedKmh <= STANDBY_MOVE_KMH) {
      u.standbyMoveSince = undefined
      return
    }
    u.standbyMoveSince ??= ts
    if (u.standbyMoveAlerted || ts - u.standbyMoveSince < STANDBY_MOVE_MS) return
    u.standbyMoveAlerted = true
    this.alert(
      {
        type: 'standby_moving',
        severity: 'warning',
        unitId: u.id,
        title: `${u.id} bergerak saat Standby`,
        message:
          'Control room mengatur unit ini Standby, tapi unit berjalan lebih dari 1 menit. Ubah statusnya kalau unit memang bekerja.',
        locationLabel: this.ctx.locator.describe(u.lon, u.lat).label,
        lon: u.lon,
        lat: u.lat,
        targetRoles: ['dispatcher'],
        createdAt: new Date(ts),
      },
      true,
    )
  }

  private handleCycle(u: LiveUnit, c: CycleRecord, ts: number, sensorLoaded: boolean | null) {
    const info = this.ctx.units.get(u.id)
    if (!info) return
    // truk dipindah fleet di tengah siklus: siklus yang selesai tetap milik fleet loader tempat ia dimuat
    const owns = (f: FleetInfo | undefined) =>
      f && (c.loaderUnitId ? f.loaderUnitId === c.loaderUnitId : f.loadGeofenceId === c.loadGeofenceId)
    const current = info.fleetId ? this.ctx.fleets.get(info.fleetId) : undefined
    const fleet = owns(current)
      ? current
      : ([...this.ctx.fleets.values()].find((f) => f.isActive && owns(f)) ?? current)
    const fleetId = fleet?.id ?? info.fleetId
    const material = c.materialCode ?? fleet?.materialCode ?? defaultMaterialCode(this.ctx)
    const nominal = payloadFor(this.ctx, info.modelId, material)
    const measured = c.measuredPayload != null && c.measuredPayload > 0 ? c.measuredPayload : null
    const payload = c.status === 'valid' ? (measured ?? nominal) : (measured ?? nominal)
    const source = measured != null ? (info.specs.payload_source ?? 'nominal') : 'nominal'
    const shift = shiftAt(new Date(c.dumpEndAt))
    const opId = this.operatorFor(u.id, c.dumpEndAt)
    const key = `${shift.shiftDate}:${shift.code}`
    // truk keluar area buang ("muat tanpa buang" tidak): titik buang khusus selesai. Sebelum onCycle supaya Dumping
    // langsung sudah ditutup waktu Next to load memindah truk
    if (isHauler(info.cls) && c.suspectReason !== 'load_without_dump')
      this.dispatch?.onDumped(u.id, c, sensorLoaded)
    if (c.status === 'valid') this.dispatch?.onCycle(u.id, fleetId, c.dumpEndAt)
    if (c.status === 'valid') {
      if (u.ritShiftKey !== key) {
        u.ritShiftKey = key
        u.rit = 0
      }
      u.rit++
    }
    const d = (x: number | null) => (x === null ? null : new Date(x))
    this.writer.enqueue('cycle', async (sql) => {
      const row = await sql.begin(async (tx) => {
        if (c.status === 'valid') {
          const q = tx as unknown as Db
          const shiftKey = { shiftDate: shift.shiftDate, shiftCode: shift.code }
          await lockShift(q, shiftKey)
          // ritase telat yang shift-nya sudah ditutup, atau yang sudah ditambah tangan di control room: tidak
          // dihitung, masuk daftar perlu dicek
          const suspectReason = (await isShiftClosed(q, shiftKey))
            ? 'shift_closed'
            : (await tripNear(q, { unitId: u.id, at: new Date(c.dumpEndAt), addedOnly: true }))
              ? 'duplicate'
              : null
          if (suspectReason) {
            c = { ...c, status: 'suspect', suspectReason }
            if (u.ritShiftKey === key) u.rit--
          }
        }
        const [r] = await tx<{ id: number }[]>`
        INSERT INTO cycle (unit_id, operator_id, loader_unit_id, fleet_id, material_code, load_geofence_id, dump_geofence_id,
                           shift_date, shift_code, queue_load_at, load_start_at, load_end_at, dump_arrive_at, dump_start_at,
                           dump_end_at, queue_load_s, load_s, haul_s, queue_dump_s, dump_s, payload, payload_source,
                           distance_loaded_m, status, suspect_reason, source)
        VALUES (${u.id}, ${opId}, ${c.loaderUnitId}, ${fleetId}, ${material}, ${c.loadGeofenceId}, ${c.dumpGeofenceId},
                ${shift.shiftDate}, ${shift.code}, ${d(c.queueLoadAt)}, ${d(c.loadStartAt)}, ${new Date(c.loadEndAt)},
                ${d(c.dumpArriveAt)}, ${d(c.dumpStartAt)}, ${new Date(c.dumpEndAt)}, ${c.queueLoadS}, ${c.loadS}, ${c.haulS},
                ${c.queueDumpS}, ${c.dumpS}, ${Math.round(payload * 100) / 100}, ${source}, ${c.distanceLoadedM},
                ${c.status}, ${c.suspectReason}, 'geofence')
        ON CONFLICT (unit_id, dump_end_at) DO NOTHING
        RETURNING id`
        return r
      })
      if (!row) return // replay batch: ritase ini sudah tercatat (#5)
      if (c.status === 'valid' && row) u.lastCycleId = row.id
      else if (c.status !== 'valid') u.lastCycleId = null
      // request material dengan target: tutup sendiri begitu ritase ini membuat targetnya tercapai
      const dumpGf = c.dumpGeofenceId
      if (c.status === 'valid' && dumpGf && this.isUrgent(dumpGf)) {
        const closed = await closeUrgentIfTargetMet(sql, dumpGf, new Date(ts))
        if (closed) {
          await reloadGeofences(sql, this.ctx)
          this.publish({ type: 'site_changed', data: { kind: 'geofence', id: closed.id } })
        }
      }
      // ritase untuk tablet dihitung dari DB sesudah baris masuk: tahan restart worker dan replay
      const shiftKey = { shiftDate: shift.shiftDate, shiftCode: shift.code }
      const n =
        c.status === 'valid' ? await tabletRitase(sql, { operatorId: opId, unitId: u.id, ...shiftKey }) : null
      this.publish(
        {
          type: 'cycle',
          data: {
            id: row?.id ?? null,
            unitId: u.id,
            fleetId,
            material,
            payload,
            status: c.status,
            ts: new Date(ts).toISOString(),
            rit: u.rit,
            operatorId: opId,
            ...shiftKey,
            operatorRit: opId && n ? n.operatorShift : null,
            operatorDayRit: opId && n ? n.operatorDay : null,
            unitDayRit: n?.unitDay ?? null,
          },
        },
        u.id,
      )
    })
  }

  /** Processor ini request material aktif? (dari geofence di memori, supaya ritase biasa tidak menambah query) */
  private isUrgent(geofenceId: string): boolean {
    const g = this.ctx.geofenceRows.find((r) => r.id === geofenceId)
    return !!g && g.isActive && g.props.urgent === true
  }

  private handleOverspeed(u: LiveUnit, ev: OverspeedEvent) {
    const loc = this.ctx.locator.describe(ev.peak.lon, ev.peak.lat)
    const opId = this.operatorFor(u.id, ev.startedAt)
    const sev = OVERSPEED_LABEL[ev.severity]
    const path = ev.path.length >= 2 ? `LINESTRING(${ev.path.map(([x, y]) => `${x} ${y}`).join(',')})` : null
    this.writer.enqueue('overspeed', async (sql) => {
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO overspeed_event (unit_id, operator_id, started_at, ended_at, duration_s, max_speed_kmh, avg_speed_kmh,
                                     speed_limit_kmh, severity, zone_ref, location_label, geom, path)
        VALUES (${u.id}, ${opId}, ${new Date(ev.startedAt)}, ${new Date(ev.endedAt)}, ${ev.durationS}, ${ev.maxSpeedKmh},
                ${ev.avgSpeedKmh}, ${ev.speedLimitKmh}, ${ev.severity}, ${ev.zoneRef}, ${loc.label},
                ST_SetSRID(ST_MakePoint(${ev.peak.lon}, ${ev.peak.lat}), 4326),
                ${path ? sql`ST_GeomFromText(${path}, 4326)` : sql`NULL`})
        ON CONFLICT (unit_id, started_at) DO NOTHING
        RETURNING id`
      if (!row) return // replay batch: event + alert sudah ada (#5)
      const a = await insertAlert(sql, {
        type: 'overspeed',
        severity: ev.severity === 'critical' ? 'critical' : 'warning',
        unitId: u.id,
        refTable: 'overspeed_event',
        refId: row?.id ?? null,
        title: `Overspeed ${u.id}: ${fmtSpeed(ev.maxSpeedKmh)} di batas ${ev.speedLimitKmh}`,
        message: `Tingkat ${sev.toLowerCase()}, ${ev.durationS} detik di atas batas.`,
        locationLabel: loc.label,
        lon: ev.peak.lon,
        lat: ev.peak.lat,
        targetRoles: this.ctx.cfg.rules.overspeed.notify_roles,
        createdAt: new Date(ev.endedAt),
        payload: {
          severity: ev.severity,
          maxSpeedKmh: ev.maxSpeedKmh,
          limitKmh: ev.speedLimitKmh,
          operatorId: opId,
        },
      })
      this.publish({ type: 'alert', data: a }, u.id)
    })
  }

  // -------------------------------------------------------------- event ops

  /** Event ops idempoten: sumber yang mengirim ulang (restart simulator, retry) tidak menggandakan data. */
  private alreadySeen(e: OpsEvent): boolean {
    const unit = 'unitId' in e ? e.unitId : ''
    // ts dari jam sim (detik bulat, tetap saat dijeda): pembeda isi event wajib masuk key
    const key = `${e.type}|${unit}|${e.ts}|${opsDedupeExtra(e)}`
    if (this.seenOps.has(key)) return true
    this.seenOps.add(key)
    if (this.seenOps.size > SEEN_OPS_MAX) {
      const first = this.seenOps.values().next().value
      if (first !== undefined) this.seenOps.delete(first)
    }
    return false
  }

  async handleOps(e: OpsEvent) {
    try {
      await this.applyOps(e)
    } catch (err) {
      // muat ulang dari DB gagal: catat dan lanjut, sisa batch tetap diproses dan di-ack (tidak hilang)
      ;(this.opts.log ?? console).error({ err, type: e.type }, 'gagal memproses event ops')
    }
  }

  private async applyOps(e: OpsEvent) {
    // unit dipegang tablet asli: status operator tiruan yang telat (Reset demo tepat sebelum login) diabaikan.
    // Sebelum alreadySeen: kalau kuncinya tercatat, ketukan operator dengan status sama di detik itu ikut dibuang
    if (e.type === 'status_set' && e.actor === 'sim_operator' && this.units.get(e.unitId)?.sessionOperatorId)
      return
    // muat ulang selalu aman diulang; dua perubahan saat jam simulasi dijeda punya ts sama
    if (!RELOAD_OPS.has(e.type) && this.alreadySeen(e)) return
    const ts = Date.parse(e.ts)
    if (ts > this.now) this.now = ts
    switch (e.type) {
      case 'status_set':
        return this.setOpStatus(e, ts)
      case 'breakdown_reported':
        return this.onBreakdown(e, ts)
      case 'breakdown_updated': {
        const u = this.units.get(e.unitId)
        if (!u) return
        if (e.status !== 'resolved') {
          // tahap antara (mis. mekanik tiba: dalam perbaikan)
          this.writer.enqueue('breakdown-stage', async (sql) => {
            const id = e.breakdownId ?? (await latestOpenBreakdownId(sql, e.unitId))
            if (!id) return
            await sql`
              UPDATE breakdown SET status = ${e.status},
                     mechanic_arrived_at = CASE WHEN ${e.status} = 'in_repair' THEN coalesce(mechanic_arrived_at, ${new Date(ts)}) ELSE mechanic_arrived_at END,
                     acknowledged_at = coalesce(acknowledged_at, ${new Date(ts)})
              WHERE id = ${id} AND status <> 'resolved'`
            this.publish(
              { type: 'breakdown_updated', data: { id, unitId: e.unitId, status: e.status } },
              e.unitId,
            )
          })
          return
        }
        const engine = {
          hm: u.hm,
          engineSeconds: u.bdEngineS != null ? Math.round(u.bdEngineS) : null,
        }
        u.bdEngineS = undefined
        this.writer.enqueue('breakdown-resolve', async (sql) => {
          const id = e.breakdownId ?? (await latestOpenBreakdownId(sql, e.unitId))
          if (!id) return
          await resolveBreakdown(sql, id, new Date(ts), engine)
          this.publishAlertUpdates(await resolveAlertsByRef(sql, 'breakdown', id, new Date(ts), e.actor))
          this.publish(
            { type: 'breakdown_updated', data: { id, unitId: e.unitId, status: 'resolved' } },
            e.unitId,
          )
        })
        u.controlAt = ts
        if (u.opStatus === 'breakdown') {
          // unit bertablet menunggu Mulai kerja (S06), unit ditahan tetap tanpa operator (S07), lainnya Operasi
          const next = statusAfterRepair({
            tabletSession: Boolean(u.sessionOperatorId),
            noOperator: Boolean(u.noOperator),
          })
          u.opSince = ts
          u.opStatus = next.status
          u.opReason = next.reasonCode
          const eff = this.effective(u, { status: 'operating', reason: null })
          this.transition(u, ts, eff.status, eff.reason, u.activity, 'tablet')
        }
        return
      }
      case 'fleet_assigned': {
        const info = this.ctx.units.get(e.unitId)
        if (info) {
          info.fleetId = e.fleetId
          // assignment baru: titik buang khusus kembali ke titik buang fleet
          info.dumpGeofenceId = null
        }
        return
      }
      case 'order_created':
        // perintah baru menggantikan Assign yang belum berlaku (web sudah membatalkannya di DB)
        this.dispatch?.onOrderGone(e.unitId, null, e.orderId)
        return
      case 'order_cancelled':
        this.dispatch?.onOrderGone(e.unitId, e.orderId)
        return
      case 'refuel_recorded':
        return this.onRefuel(e, ts)
      case 'order_acked':
        this.dispatch?.onOrderAcked(
          e.orderId,
          e.unitId,
          ts,
          this.units.get(e.unitId)?.sessionOperatorId ?? null,
        )
        return
      case 'fleet_changed':
        await this.dispatch?.reloadFleets()
        // material area muat bisa ikut berubah (Setting fleet)
        await reloadGeofences(this.sql, this.ctx)
        return
      case 'suggestion_evaluate':
        this.dispatch?.forceEvaluate()
        this.dispatch?.evaluate(ts)
        return
      case 'demo_reset':
        for (const u of this.units.values()) u.noOperator = false
        await this.writer.flush()
        await this.dispatch?.resetFromDb()
        await reloadGeofences(this.sql, this.ctx)
        return
      case 'operator_session': {
        const u = this.units.get(e.unitId)
        if (u) {
          applySessionEvent(u, { operatorId: e.operatorId, hold: e.hold })
          // login tablet atau unit dilepas/ditahan: sesi sim unit ini sudah ditutup web (replaced)
          u.simOperatorId = null
        }
        return
      }
      case 'sim_operator_session':
        return this.onSimSession(e, ts)
      case 'session_hm_filled':
        // HM akhir sesi itu sudah terisi: alert "HM akhir belum diisi" selesai
        this.writer.enqueue('hm-filled', async (sql) => {
          this.publishAlertUpdates(
            await resolveAlertsByRef(sql, 'operator_session', e.sessionId, new Date(ts), e.actor),
          )
        })
        return
      case 'weather_changed':
        this.writer.enqueue('weather', async (sql) => {
          await sql`UPDATE weather_log SET ended_at = ${new Date(ts)} WHERE ended_at IS NULL`
          await sql`INSERT INTO weather_log (started_at, condition) VALUES (${new Date(ts)}, ${e.condition})`
        })
        return
      case 'road_changed':
        await reloadRoads(this.sql, this.ctx)
        return
      case 'geofence_changed':
        await reloadGeofences(this.sql, this.ctx)
        return
      case 'rules_changed':
        await reloadRules(this.sql, this.ctx)
        resetTargetShift()
        return
      case 'units_changed':
        await this.reloadUnits()
        return
      case 'cycles_corrected': {
        // ritase yang masih antre ditulis dulu, baru dihitung ulang
        await this.writer.flush()
        const s = shiftAt(new Date(this.now))
        await this.loadRitase(s.shiftDate, s.code)
        return
      }
      case 'materials_changed':
        await reloadMaterials(this.sql, this.ctx)
        // material baru/aktif tengah shift: target shift berjalan perlu diisi (insert ON CONFLICT DO NOTHING)
        resetTargetShift()
        return
      case 'shift_schedule_changed':
        // web sudah mengirim `cmd:sim shift_schedule`
        await loadScheduleIntoProcess(this.sql, this.redis, {
          channels: this.opts.channels,
          notifySim: false,
        })
        return
      default:
        return
    }
  }

  /** Status dasar unit dari operator/dispatcher/tablet (jalur `status_set`). Selama breakdown, status lain diabaikan. */
  private setOpStatus(
    e: {
      unitId: string
      status: UnitStatus
      reasonCode: string | null
      source: LiveUnit['opSource']
      queued?: boolean
    },
    ts: number,
  ) {
    const u = this.units.get(e.unitId)
    if (!u) return
    // breakdown hanya selesai lewat breakdown_updated resolved (control room). Status lain yang datang
    // selama breakdown terbuka (mis. operator tiruan simulator yang memulihkan state lama) diabaikan.
    if (u.opStatus === 'breakdown' && e.status !== 'breakdown') return
    // kiriman tertunda tablet tidak menimpa perubahan control room yang lebih baru
    if (e.queued && ts < (u.controlAt ?? 0)) return
    if (e.source === 'dispatcher') u.controlAt = ts
    if (e.status === 'operating' && u.opStatus !== 'operating') u.opSince = ts
    u.opStatus = e.status
    u.opReason = e.reasonCode
    u.opSource = e.source
    u.standbyMoveSince = undefined
    u.standbyMoveAlerted = false
    const eff = this.effective(u, { status: 'operating', reason: null })
    // aktivitas dipertahankan; status 'operating' akan dihitung ulang dari telemetri berikutnya
    this.transition(u, ts, eff.status, eff.reason, u.activity, e.source)
  }

  private operatorChanged(
    unitId: string,
    at: string,
    op: { operatorId: string; operatorName: string; sessionId: number } | null = null,
  ) {
    this.publish({
      type: 'operator_changed',
      data: {
        unitId,
        operatorId: op?.operatorId ?? null,
        operatorName: op?.operatorName ?? null,
        sessionId: op?.sessionId ?? null,
        at,
      },
    })
  }

  /**
   * Operator simulasi login/logout (data mentah dari simulator). Worker yang menulis sesi `source = 'sim'`.
   * Unit yang dipegang tablet asli diabaikan. Control room bisa mengganti operatornya di tengah shift: interval
   * status dipotong di situ dan unit yang ditinggalkannya kembali ke roster.
   */
  private onSimSession(e: Extract<OpsEvent, { type: 'sim_operator_session' }>, ts: number) {
    const u = this.units.get(e.unitId)
    if (!u) return
    const at = new Date(ts)
    if (e.action === 'login') {
      if (u.sessionOperatorId) return
      const shiftOfLogin = shiftKey(shiftAt(at))
      const replaced = u.simOperatorId && u.simOperatorId !== e.operatorId && u.simShiftKey === shiftOfLogin
      for (const other of this.units.values()) {
        if (other === u || other.simOperatorId !== e.operatorId) continue
        other.simOperatorId = null
        this.operatorChanged(other.id, e.ts)
      }
      u.simOperatorId = e.operatorId
      u.simShiftKey = shiftOfLogin
      // unit ditahan yang dilepas simulator di awal shift kembali teratribusi ke roster
      u.noOperator = false
      if (replaced) {
        u.logShiftKey = '' // paksa interval baru atas nama operator pengganti
        this.transition(u, ts, u.status, u.reason, u.activity, u.opSource)
      }
      this.writer.enqueue('sim-session', async (sql) => {
        const shift = shiftAt(at)
        const r = await openSimSession(sql, {
          unitId: e.unitId,
          operatorId: e.operatorId,
          at,
          shiftDate: shift.shiftDate,
          shiftCode: shift.code,
        })
        if (!r) {
          if (u.simOperatorId === e.operatorId) u.simOperatorId = null
          return
        }
        if (r.created)
          this.operatorChanged(e.unitId, e.ts, {
            operatorId: e.operatorId,
            operatorName: r.operatorName,
            sessionId: r.id,
          })
      })
      return
    }
    if (u.simOperatorId === e.operatorId) u.simOperatorId = null
    this.writer.enqueue('sim-session', async (sql) => {
      const closed = await closeSimSession(sql, { unitId: e.unitId, operatorId: e.operatorId, at })
      if (closed && !u.sessionOperatorId) this.operatorChanged(e.unitId, e.ts)
    })
  }

  /** Sesi sim yang ditutup di jam selesai shift-nya (simulator berhenti): lepas status login dan beri tahu UI. */
  onSimSessionsClosed(list: OpenSessionRow[]): void {
    for (const s of list) {
      const u = this.units.get(s.unitId)
      if (u && u.simOperatorId === s.operatorId) u.simOperatorId = null
      if (!u?.sessionOperatorId) {
        this.operatorChanged(s.unitId, shiftByDate(s.shiftDate, s.shiftCode).end.toISOString())
      }
    }
  }

  /**
   * Sesi yang baru ditutup otomatis (timeout): unit ditahan tanpa operator, Standby S07 (kecuali breakdown),
   * simulator diminta menahan unit, dan dispatcher diberi tahu HM akhirnya belum diisi.
   */
  async onSessionsTimedOut(
    list: Array<{ session: OpenSessionRow; summary: SessionSummary }>,
    at: Date = new Date(this.now || Date.now()),
  ) {
    for (const { session } of list) {
      // satu sesi gagal tidak boleh membuat sesi lain tidak ditahan dan tidak diberi alert
      try {
        await this.handleTimedOutSession(session, at)
      } catch (err) {
        const log = this.opts.log ?? console
        log.error({ err, sessionId: session.id, unitId: session.unitId }, 'gagal memproses sesi timeout')
      }
    }
  }

  private async handleTimedOutSession(session: OpenSessionRow, at: Date) {
    const u = this.units.get(session.unitId)
    // login baru yang masuk sejak sesi ini ditutup jangan ditimpa "tanpa operator" (#48)
    if (u && (!u.sessionOperatorId || u.sessionOperatorId === session.operatorId)) {
      // tanda tanpa operator dulu, supaya interval Standby berikut tidak dicatat atas nama operator lama
      applySessionEvent(u, { operatorId: null, hold: true })
      this.operatorChanged(u.id, at.toISOString())
      this.setOpStatus(
        { unitId: u.id, status: 'standby', reasonCode: NO_OPERATOR_REASON, source: 'tablet' },
        at.getTime(),
      )
      await this.redis.publish(
        this.opts.channels.simCommand,
        JSON.stringify({ cmd: 'tablet', unitId: u.id, attached: false, hold: true } satisfies SimCommand),
      )
    }
    const [op] = await this.sql<{ fullName: string }[]>`
      SELECT full_name FROM operator WHERE id = ${session.operatorId}`
    const shift = shiftByDate(session.shiftDate, session.shiftCode)
    this.alert({
      type: 'hm_missing',
      severity: 'info',
      unitId: session.unitId,
      refTable: 'operator_session',
      refId: session.id,
      title: `HM akhir ${session.unitId} belum diisi`,
      message: `${op?.fullName ?? session.operatorId}, ${shift.name} ${session.shiftDate}`,
      targetRoles: ['dispatcher'],
      createdAt: at,
    })
  }

  /** Tambah detik mesin hidup breakdown; tiap genap 1 menit ditulis ke breakdown terbuka supaya papan bisa menampilkan. */
  private addBreakdownEngine(u: LiveUnit, s: number) {
    if (s <= 0) return
    const before = u.bdEngineS ?? 0
    u.bdEngineS = before + s
    if (Math.floor(u.bdEngineS / 60) === Math.floor(before / 60)) return
    const secs = Math.round(u.bdEngineS)
    this.writer.enqueue('breakdown-engine', async (sql) => {
      await sql`UPDATE breakdown SET engine_seconds = ${secs}
                WHERE unit_id = ${u.id} AND status <> 'resolved'`
    })
  }

  private onBreakdown(e: Extract<OpsEvent, { type: 'breakdown_reported' }>, ts: number) {
    const u = this.units.get(e.unitId)
    if (!u) return
    const lon = e.lon ?? u.lon
    const lat = e.lat ?? u.lat
    const loc = this.ctx.locator.describe(lon, lat)
    const opId = this.operatorFor(u.id, ts)
    u.opStatus = 'breakdown'
    u.opReason = null
    u.opSource = 'tablet'
    u.bdEngineS = 0
    const hm = u.hm
    this.transition(u, ts, 'breakdown', null, u.activity, 'tablet')
    this.writer.enqueue('breakdown', async (sql) => {
      const [cat] = await sql<{ name: string; safetyAlert: boolean }[]>`
        SELECT name, safety_alert FROM breakdown_category WHERE code = ${e.categoryCode}`
      const id =
        e.breakdownId ??
        (await insertBreakdown(sql, {
          unitId: u.id,
          operatorId: opId,
          categoryCode: e.categoryCode,
          description: e.note,
          source: 'tablet',
          locationLabel: loc.label,
          lon,
          lat,
          reportedAt: new Date(ts),
          hm,
        }))
      // unit sudah punya breakdown terbuka: breakdown itu sudah punya alert
      if (id === null) return
      const roles = ['dispatcher', 'maintenance', ...(cat?.safetyAlert ? ['safety'] : [])]
      const a = await insertAlert(sql, {
        type: 'breakdown',
        severity: 'critical',
        unitId: u.id,
        refTable: 'breakdown',
        refId: id,
        title: `${u.id} breakdown: ${cat?.name ?? e.categoryCode}`,
        message: e.note ?? 'Dilaporkan dari tablet operator. Tugaskan mekanik dari papan Breakdown.',
        locationLabel: loc.label,
        lon,
        lat,
        targetRoles: roles,
        createdAt: new Date(ts),
        actor: e.actor,
        payload: { categoryCode: e.categoryCode, operatorId: opId },
      })
      this.publish({ type: 'alert', data: a }, u.id)
      this.publish({ type: 'breakdown_updated', data: { id, unitId: u.id, status: 'reported' } }, u.id)
    })
  }

  private onRefuel(e: Extract<OpsEvent, { type: 'refuel_recorded' }>, ts: number) {
    const u = this.units.get(e.unitId)
    if (!u) return
    const consumed =
      u.totalAtLastRefuel != null && u.fuelTotal != null ? u.fuelTotal - u.totalAtLastRefuel : null
    u.totalAtLastRefuel = u.fuelTotal
    const dev = consumed != null ? refuelDeviationPct(e.liters, consumed) : null
    const threshold = this.ctx.cfg.rules.fuel.refuel_reconciliation_pct
    this.writer.enqueue('refuel', async (sql) => {
      const geom =
        e.lon != null && e.lat != null ? sql`ST_SetSRID(ST_MakePoint(${e.lon}, ${e.lat}), 4326)` : sql`NULL`
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO refuel_event (unit_id, ts, liters, source, hm, fuelman, geom, consumed_since_prev_l, deviation_pct)
        VALUES (${u.id}, ${new Date(ts)}, ${e.liters}, ${e.source}, ${e.hm}, ${e.fuelman}, ${geom},
                ${consumed != null ? Math.round(consumed * 10) / 10 : null}, ${dev != null ? Math.round(dev * 100) / 100 : null})
        ON CONFLICT (unit_id, ts) DO NOTHING
        RETURNING id`
      if (!row) return // replay batch: isi BBM + alert sudah ada (#5)
      if (dev != null && Math.abs(dev) > threshold) {
        const a = await insertAlert(sql, {
          type: 'fuel_anomaly',
          severity: 'warning',
          unitId: u.id,
          refTable: 'refuel_event',
          refId: row?.id ?? null,
          title: `Selisih fuel ${u.id}: ${dev.toFixed(1).replace('.', ',')}%`,
          message: `Isi ulang ${e.liters} L, terbakar menurut flow meter ${Math.round(consumed ?? 0)} L sejak isi sebelumnya.`,
          locationLabel: 'Fuel Station',
          lon: e.lon,
          lat: e.lat,
          targetRoles: ['dispatcher', 'maintenance', 'manager'],
          createdAt: new Date(ts),
          payload: { liters: e.liters, consumed, deviationPct: dev },
        })
        this.publish({ type: 'alert', data: a }, u.id)
      }
    })
  }

  // ------------------------------------------------------------- periodik

  /** Unit tanpa data > timeout jadi offline (pakai jam simulasi). */
  checkOffline(simNow: number) {
    const timeout = this.ctx.cfg.rules.offline.timeout_s * 1000
    for (const u of this.units.values()) {
      if (u.offline || u.lastTs === 0 || simNow - u.lastTs <= timeout) continue
      u.offline = true
      this.transition(u, u.lastTs + 1000, 'offline', null, u.activity, 'auto')
      {
        const loc = this.ctx.locator.describe(u.lon, u.lat)
        this.alert({
          type: 'offline',
          severity: 'warning',
          unitId: u.id,
          title: `Sinyal ${u.id} hilang`,
          message: `Tidak ada data lebih dari ${this.ctx.cfg.rules.offline.timeout_s} detik. Data yang tertahan di perangkat akan masuk otomatis saat sinyal pulih.`,
          locationLabel: loc.label,
          lon: u.lon,
          lat: u.lat,
          targetRoles: ['dispatcher'],
          createdAt: new Date(u.lastTs + timeout),
        })
      }
    }
  }

  /** `shiftKey` = `shiftDate:code` shift berjalan; rit shift lain dikirim 0. */
  liteUnits(shiftKey: string): UnitLite[] {
    const out: UnitLite[] = []
    for (const u of this.units.values()) {
      if (u.lastTs === 0) continue
      const info = this.ctx.units.get(u.id)
      const fuel = u.fuelLevel ? fuelLevelView(u.fuelLevel.l, info?.specs.tank_l) : null
      out.push({
        id: u.id,
        // 6 desimal = sekitar 0,1 m, cukup untuk peta; payload SSE per unit lebih kecil (#26)
        lat: Math.round(u.lat * 1e6) / 1e6,
        lon: Math.round(u.lon * 1e6) / 1e6,
        spd: Math.round(u.spd),
        hdg: Math.round(u.hdg),
        st: u.status,
        rs: u.reason ?? null,
        act: u.activity,
        ld: u.loaded,
        fl: info?.fleetId ?? null,
        loc: this.locationLabel(u),
        lim: u.limit,
        ovs: u.ovs,
        rit: u.ritShiftKey === shiftKey ? u.rit : 0,
        // tanpa bacaan sensor field tidak ada sama sekali (UI tampil '-'), worker tidak mengarang angka
        ...(fuel && { fuel: fuel.pct, fuelL: fuel.liters }),
        hm: u.hm != null ? Math.round(u.hm * 10) / 10 : null,
        payload: u.payload,
      })
    }
    return out
  }

  private readonly locCache = new Map<string, { lon: number; lat: number; label: string }>()

  /** Label lokasi (di-cache, dihitung ulang kalau unit bergeser > ~20 m). */
  private locationLabel(u: LiveUnit): string {
    const c = this.locCache.get(u.id)
    if (c && Math.abs(c.lon - u.lon) < 0.0002 && Math.abs(c.lat - u.lat) < 0.0002) return c.label
    const label = this.ctx.locator.describe(u.lon, u.lat).label
    this.locCache.set(u.id, { lon: u.lon, lat: u.lat, label })
    return label
  }

  /** `lite`: hasil `liteUnits` yang sudah dihitung di tick yang sama (supaya tidak dihitung 2x). */
  liveUnits(shiftKey: string, lite: UnitLite[] = this.liteUnits(shiftKey)): UnitLive[] {
    return lite.map((l) => {
      const u = this.units.get(l.id) as LiveUnit
      const info = this.ctx.units.get(l.id)
      return {
        ...l,
        cls: info?.cls ?? '',
        modelId: info?.modelId ?? '',
        reason: u.reason,
        operatorId: this.operatorFor(u.id, u.lastTs),
        loggedIn: loggedInOperator(u) !== null,
        limit: u.limit,
        ovs: u.ovs,
        payload: u.payload,
        fuelLph: u.fuelLph != null ? Math.round(u.fuelLph * 10) / 10 : null,
        hm: l.hm ?? null,
        ign: u.ign,
        zones: u.zones,
        since: new Date(u.since).toISOString(),
        ts: new Date(u.lastTs).toISOString(),
      }
    })
  }

  /** Ritase shift berjalan per unit dari DB (saat start dan sesudah koreksi control room). */
  async loadRitase(shiftDate: string, shiftCode: string) {
    const rows = await this.sql<{ unitId: string; n: number }[]>`
      SELECT unit_id, count(*)::int AS n FROM cycle
      WHERE shift_date = ${shiftDate} AND shift_code = ${shiftCode} AND status <> 'suspect' GROUP BY unit_id`
    const key = `${shiftDate}:${shiftCode}`
    const count = new Map(rows.map((r) => [r.unitId, r.n]))
    for (const u of this.units.values()) {
      u.rit = count.get(u.id) ?? 0
      u.ritShiftKey = key
    }
  }
}

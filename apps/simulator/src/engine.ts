/**
 * Mesin simulasi: emulator GPS + flow meter + payload meter di 40 unit, plus operator tiruan.
 * Murni tanpa IO: keluaran lewat `Sink` (telemetri mentah & event yang di dunia nyata diinput manusia).
 * Simulator TIDAK menghitung turunan (ritase, overspeed, status jam kerja). Lihat docs/07-simulator.md.
 */
import {
  chainRoad,
  type EdgeRef,
  edgeAt,
  INITIAL_SCHEDULE,
  ishomaWindowFor,
  type Path,
  pointAt,
  READY_NO_OPERATOR_REASON,
  READY_REASON,
  type ShiftSchedule,
  scheduleFromWire,
  scheduleToWire,
  shiftAtIn,
  signLimit,
  signsBySegment,
  simLoginDelayMs,
  siteMinuteOfDay,
  type XY,
} from '@fms/domain'
import type {
  FleetWorldData,
  OpsEvent,
  SimCommand,
  SimFleetDef,
  TelemetryV1,
  UnitStatus,
  WeatherCondition,
} from '@fms/shared'
import { isHauler, shiftScheduleWireSchema } from '@fms/shared'
import type { EquipmentModel, UnitMaster } from '@fms/shared/master'
import { appendPoint, gradeSpeedKmh, splicePath, step, straightPath } from './movement'
import { Rng } from './rng'
import type { World } from './world'

export type Sink = {
  telemetry(msg: TelemetryV1): void
  ops(ev: OpsEvent): void
}

export type EngineOptions = {
  seed: number
  emitIntervalS: number
  randomEvents: boolean
  randomWeather: boolean
}

type Phase =
  | 'shift_start'
  | 'to_loader'
  | 'queue_load'
  | 'spot'
  | 'loading'
  | 'haul'
  | 'queue_dump'
  | 'dump'
  | 'to_fuel'
  | 'refuel'
  | 'travel'
  | 'standby'
  | 'breakdown'
  | 'parked'
  | 'ishoma'
  | 'idle_stop'
  | 'work' // excavator / dozer bekerja di tempat
  | 'patrol'

/** Unit berhenti sementara; fase yang dilanjutkan ada di `resume`. */
const INTERRUPTED: Phase[] = ['standby', 'ishoma', 'breakdown', 'shift_start', 'idle_stop']

type Behavior = 'truck' | 'loader' | 'dozer' | 'patrol' | 'parked'

export type SimUnit = {
  id: string
  cls: UnitMaster['class']
  modelId: string
  deviceId: string
  behavior: Behavior
  rng: Rng
  pos: XY
  heading: number
  path: Path | null
  d: number
  v: number
  stopAt: number | null
  lane: number
  phase: Phase
  /** fase yang dilanjutkan setelah interupsi (shift start, standby, ishoma, breakdown) */
  resume: Phase | null
  phaseUntil: number
  status: UnitStatus
  reason: string | null
  loaded: boolean
  payload: number
  fuelLevel: number
  tankL: number
  totalizer: number
  hm: number
  ignition: boolean
  operatorId: string | null
  compliance: number
  aggressive: boolean
  moodFactor: number
  moodUntil: number
  fleetId: string | null
  pendingFleetId: string | null | undefined
  /** perintah Next to load yang mengisi `pendingFleetId` (bisa dibatalkan) */
  pendingLoadOrder?: number | null
  /**
   * Titik buang khusus truk (Assign) selama di fleet `fleetId` (id dasar, tanpa alias). Jalur angkut dan kembali
   * dihitung dari graf. Pindah fleet = tidak berlaku lagi.
   */
  dumpOverride?: { fleetId: string; node: string } | null
  /** Next to dump: titik buang baru dipakai begitu muat berikutnya selesai */
  pendingDump?: { orderId: number; node: string } | null
  ishomaGroup: 0 | 1
  ishomaPending: boolean
  /** sedang ke / di Parkir Unit untuk Standby (`schedule.standby_at_park`): alasan yang dicatat saat tiba */
  parkReason?: string | null
  /** lama Standby setelah tiba di parkir (ms); kosong = sampai dilepas (akhir jendela ISHOMA) */
  parkHoldMs?: number
  lastEmit: number
  emitOffset: number
  /** sampel tertahan saat sinyal hilang (dikirim belakangan dengan ts asli) */
  offlineUntil: number
  buffer: TelemetryV1[]
  /** unit dipegang tablet asli: simulator tidak mengambil aksi operator */
  tablet: boolean
  /** shift operator selesai / sesi habis: unit parkir S07, operator tiruan tidak mengambil alih */
  held: boolean
  /** patroli: daftar node tujuan & indeks */
  waypoints: string[]
  wpIndex: number
  homeNode: string
  /** target speed patroli (km/jam) */
  patrolKmh: [number, number]
  /** breakdown acak yang diperbaiki otomatis (operator tiruan) */
  autoRepairAt: number
  /** mekanik mulai bekerja (ms, 0 = belum): mesin dihidupkan berkala untuk tes */
  repairSince: number
  /** titik kerja (excavator/dozer) */
  anchor: XY | null
  /** operator sesi simulasi yang dianggap terbuka (sudah dikirim login, belum logout) */
  simSession: string | null
  /** jam login operator simulasi yang tertunda (ms), null = tidak ada */
  simLoginAt: number | null
  /** event dashcam (DMS) yang ikut di sampel telemetri berikutnya */
  dms?: 'drowsy' | 'fatigue'
}

type FleetRt = {
  id: string
  def: SimFleetDef
  active: boolean
  /** excavator lama; fleet dikunci front = null (truk dimuat tanpa unit alat muat) */
  loaderId: string | null
  haul: Path
  ret: Path
  loadNode: string
  dumpNode: string
  queue: string[]
  loading: string | null
  loaderPos: XY
}

type DumpRt = { node: string; capacity: number; occupants: string[]; queue: string[] }

const MIN = 60_000
/** Truk pertama yang menunggu excavator berhenti di jalan masuk, di luar area front (radius 70 m) = kotak kuning. */
const QUEUE_LOAD_FIRST_M = 80
/** Truk pertama yang menunggu slot buang berhenti di luar area disposal (radius 85 m) = kotak kuning. */
const QUEUE_DUMP_FIRST_M = 95
/** Gabung antrian buang: lebih jauh dari titik tunggu terjauh (95 + 30 x 3). */
const DUMP_JOIN_M = 200

/**
 * Mesin unit breakdown saat mekanik bekerja: dibongkar dulu 8 menit, lalu tiap 12 menit mesin dihidupkan 4 menit
 * untuk tes (HM ikut naik). `since` 0 = mekanik belum bekerja, mesin mati.
 */
export function repairTestRun(t: number, since: number): boolean {
  return since > 0 && t >= since && (t - since) % (12 * MIN) >= 8 * MIN
}

/**
 * Bacaan sensor level tangki (L) seperti fuel sender asli: solar bergoyang saat jalan (sd 1,5% tangki),
 * sedikit saat diam (sd 0,3%), lalu dikuantisasi per 0,5% tangki dan dibatasi 0..tangki.
 */
export function fuelSenderReading(levelL: number, tankL: number, moving: boolean, rng: Rng): number {
  const step = tankL * 0.005
  const noisy = levelL + rng.normal(0, tankL * (moving ? 0.015 : 0.003))
  return Math.round(Math.min(tankL, Math.max(0, Math.round(noisy / step) * step)) * 10) / 10
}

/**
 * Alias runtime fleet lama (`F1~prev`): truk yang sedang bermuatan saat jalur fleet berubah
 * menyelesaikan siklusnya di jalur lama, lalu pindah ke fleet aslinya (`pendingFleetId`).
 */
const ALIAS = '~prev'
const isAlias = (id: string) => id.includes('~')
const baseFleetId = (id: string) => id.split('~')[0] as string

/** Fase diam truk bertablet: reset demo cukup mengganti fleet, tanpa menjalankan truk. */
const TABLET_IDLE: Phase[] = ['standby', 'shift_start', 'ishoma', 'idle_stop', 'parked', 'breakdown']

/** Kelas yang tidak pernah berpindah: diam di titik penempatan (pit, disposal, workshop). */
const STATIONARY_CLASSES: ReadonlySet<string> = new Set(['tower_light', 'genset'])
/** Model support yang diam di tempat (pompa, kompresor, mesin las, water fill, forklift/telehandler workshop). */
const STATIONARY_MODELS: ReadonlySet<string> = new Set([
  'POMPA-AIR',
  'COMPRESSOR',
  'MESIN-LAS',
  'WATER-FILL',
  'FORKLIFT',
  'TELEHANDLER',
  'UNKNOWN',
])

/** Jeda sampel GPS untuk histori warm-up yang sudah lewat (lihat `coarseEmitUntil`). */
export const WARMUP_EMIT_INTERVAL_S = 10

export class SimEngine {
  simTime: number
  /**
   * Sebelum jam ini (ms) alat mengirim sampel tiap `WARMUP_EMIT_INTERVAL_S`, bukan `emitIntervalS`: warm-up shift
   * panjang x 300 unit jadi 5x lebih sedikit pesan untuk dikejar worker. Masih di bawah batas jeda interpreter (30 detik).
   */
  coarseEmitUntil = 0
  speed = 1
  paused = false
  weather: WeatherCondition = 'cerah'
  /** sampai kapan jalan licin setelah hujan (batas speed diturunkan) */
  slipperyUntil = 0
  units = new Map<string, SimUnit>()
  fleets = new Map<string, FleetRt>()
  dumps = new Map<string, DumpRt>()
  private lastRandomBreakdown = Number.NEGATIVE_INFINITY
  /** perintah dispatch yang menunggu "Terima" dari operator tiruan */
  private pendingOrders: { at: number; cmd: Extract<SimCommand, { cmd: 'order' }> }[] = []
  private idleEventsShift = new Map<string, number>()
  private currentShiftKey = ''
  private readonly worldRng: Rng
  /** RNG terpisah untuk event dashcam supaya gerak unit dan `sim:check` tidak bergeser */
  private readonly dmsRng: Rng
  /** RNG terpisah untuk noise sensor level tangki, alasan sama dengan `dmsRng` */
  private readonly senderRng: Rng
  private readonly dashcamUnits: ReadonlySet<string>
  /** jadwal shift (salinan dari Redis); engine tidak menyentuh penahan global */
  private schedule: ShiftSchedule
  private ishomaCache: { key: string; schedule: ShiftSchedule; w: { start: Date; end: Date } | null } | null =
    null

  constructor(
    readonly world: World,
    readonly sink: Sink,
    readonly opts: EngineOptions,
    startTime: number,
    schedule: ShiftSchedule = INITIAL_SCHEDULE,
  ) {
    this.schedule = schedule
    this.simTime = startTime
    this.worldRng = Rng.fromKey(opts.seed, 'world')
    this.dmsRng = Rng.fromKey(opts.seed, 'dms')
    this.senderRng = Rng.fromKey(opts.seed, 'fuel-sender')
    this.dashcamUnits = new Set(this.world.units.filter((m) => m.devices.dashcam !== null).map((m) => m.id))
    this.syncFleets()
    this.setupUnits()
    this.currentShiftKey = this.shiftKey(startTime)
    this.sessionUnits = new Set(this.world.units.filter((m) => m.devices.tablet !== null).map((m) => m.id))
    // operator roster shift berjalan login dengan jeda yang sama seperti serah terima (atau langsung kalau lewat)
    const shiftStart = shiftAtIn(this.schedule, new Date(startTime)).start.getTime()
    for (const u of this.units.values()) {
      if (!this.sessionUnits.has(u.id)) continue
      u.simLoginAt = Math.max(startTime, shiftStart + this.loginDelay(u.id, this.currentShiftKey))
    }
  }

  /** Unit yang punya tablet: operatornya ikut "absen" (sesi simulasi). LV tanpa tablet tidak. */
  private readonly sessionUnits: ReadonlySet<string>

  /** Jeda login operator simulasi per unit per shift, RNG terpisah supaya gerak unit tidak bergeser. */
  private loginDelay(unitId: string, shiftKey: string): number {
    const r = Rng.fromKey(this.opts.seed, `${unitId}:${shiftKey}:login`)
    return simLoginDelayMs(r.next(), r.next())
  }

  private emitSession(u: SimUnit, action: 'login' | 'logout', operatorId: string) {
    this.sink.ops({
      type: 'sim_operator_session',
      ts: new Date(this.simTime).toISOString(),
      actor: 'sim_operator',
      unitId: u.id,
      operatorId,
      action,
    })
  }

  /** Unit ditahan (Shift selesai, timeout, logout teknis) dilepas ke simulator saat shift berikutnya mulai. */
  private releaseHeld(u: SimUnit, t: number) {
    u.held = false
    if (u.behavior === 'parked') {
      const m = this.world.units.find((x) => x.id === u.id)
      u.phase = 'parked'
      u.resume = null
      u.ignition = false
      this.setOpStatus(u, m?.initial.status ?? 'standby', m?.initial.reason_code ?? null)
      return
    }
    this.interrupt(u, 'shift_start', t + 30 * MIN)
  }

  /** Login operator simulasi yang sudah jatuh tempo (unit bertablet atau ditahan: dibuang). */
  private runSimLogins(t: number) {
    for (const u of this.units.values()) {
      if (u.simLoginAt === null || u.simLoginAt > t) continue
      u.simLoginAt = null
      if (u.tablet || u.held || !u.operatorId) continue
      u.simSession = u.operatorId
      this.emitSession(u, 'login', u.operatorId)
    }
  }

  get shiftSchedule(): ShiftSchedule {
    return this.schedule
  }

  /** Jadwal baru (dari `cmd:sim shift_schedule`); pergantian shift dan ISHOMA berikutnya ikut jadwal ini. */
  setSchedule(s: ShiftSchedule): void {
    this.schedule = s
    this.ishomaCache = null
  }

  // ------------------------------------------------------------------ setup

  private shiftKey(t: number) {
    const s = shiftAtIn(this.schedule, new Date(t))
    return `${s.shiftDate}:${s.code}`
  }

  private model(u: SimUnit): EquipmentModel {
    const m = this.world.models.get(u.modelId)
    if (!m) throw new Error(`Model ${u.modelId} tidak ada`)
    return m
  }

  /** Excavator di sisi kanan titik muat (ujung jalur kembali), `side` m dari as jalan (default 15). */
  private loaderPosFor(ret: Path, side = 15): XY {
    const end = pointAt(ret, ret.lengthM)
    const rad = (end.headingDeg * Math.PI) / 180
    return { x: end.x + Math.cos(rad) * side, y: end.y - Math.sin(rad) * side }
  }

  private ensureDump(node: string) {
    if (!this.dumps.has(node)) {
      const capacity = node === 'ROM' ? 1 : 2
      this.dumps.set(node, { node, capacity, occupants: [], queue: [] })
    }
  }

  /** Fleet aktif yang memakai excavator ini (fleet nonaktif kalau tidak ada yang aktif). Alias tidak ikut. */
  fleetOfLoader(unitId: string): FleetRt | undefined {
    let inactive: FleetRt | undefined
    for (const f of this.fleets.values()) {
      if (isAlias(f.id) || f.loaderId !== unitId) continue
      if (f.active) return f
      inactive ??= f
    }
    return inactive
  }

  /**
   * Ganti data fleet (dan jalan, kalau ada) dari database lalu sinkronkan runtime fleet tanpa membuat truk
   * melompat. Kembali ID rute yang dibuang karena tidak bisa disambung di graf baru.
   */
  applyFleetData(d: FleetWorldData): string[] {
    const dropped = this.world.setFleetData(d)
    if (d.roads) this.invalidateLimits()
    this.syncFleets()
    return dropped
  }

  private dropAliasIfUnused(alias: string) {
    for (const u of this.units.values()) if (u.fleetId === alias || u.pendingFleetId === alias) return
    this.fleets.delete(alias)
  }

  private freeAlias(id: string): string {
    let n = 1
    let name = `${id}${ALIAS}`
    while (this.fleets.has(name)) name = `${id}${ALIAS}${++n}`
    return name
  }

  /**
   * Upsert runtime fleet dari `world.fleets`. Jalur berubah: truk bermuatan pindah ke alias jalur lama
   * dan memakai jalur baru setelah buang. Excavator yang baru jadi alat muat fleet aktif dibangunkan.
   */
  private syncFleets() {
    const activeLoaderBefore = new Set<string>()
    for (const f of this.fleets.values())
      if (!isAlias(f.id) && f.active && f.loaderId) activeLoaderBefore.add(f.loaderId)

    const seen = new Set<string>()
    /** excavator yang digantikan alat muat lain di titik muat ini (Cari pengganti excavator) */
    const movedOut: { unitId: string; from: XY; ret: Path }[] = []
    for (const def of this.world.fleets) {
      seen.add(def.id)
      const haul = this.world.path(def.haul.id)
      const ret = this.world.path(def.ret.id)
      this.ensureDump(def.dumpNode)
      const rt = this.fleets.get(def.id)
      if (!rt) {
        this.fleets.set(def.id, {
          id: def.id,
          def,
          active: def.active,
          loaderId: def.loaderId,
          haul,
          ret,
          loadNode: def.loadNode,
          dumpNode: def.dumpNode,
          queue: [],
          loading: null,
          loaderPos: this.loaderPosFor(ret),
        })
        continue
      }
      const loadChanged = rt.loadNode !== def.loadNode || rt.loaderId !== def.loaderId
      const pathChanged = rt.haul !== haul || rt.ret !== ret || rt.dumpNode !== def.dumpNode || loadChanged
      if (pathChanged) {
        const movers = [...this.units.values()].filter(
          (u) =>
            u.fleetId === def.id &&
            (u.loaded || (loadChanged && (u.phase === 'loading' || u.phase === 'spot'))),
        )
        if (movers.length > 0) {
          const alias = this.freeAlias(def.id)
          this.fleets.set(alias, { ...rt, id: alias, queue: [...rt.queue] })
          for (const u of movers) {
            u.fleetId = alias
            // pending null (dilepas dari fleet saat bermuatan) harus bertahan
            u.pendingFleetId = u.pendingFleetId === undefined ? def.id : u.pendingFleetId
            rt.queue = rt.queue.filter((x) => x !== u.id)
            if (rt.loading === u.id) rt.loading = null
          }
        }
        if (loadChanged) {
          rt.queue = []
          rt.loading = null
        }
        const ex = def.loaderId ? this.units.get(def.loaderId) : undefined
        const keepAnchor =
          ex?.anchor &&
          rt.loaderId === def.loaderId &&
          Math.hypot(
            ex.anchor.x - this.world.nodePt(def.loadNode).x,
            ex.anchor.y - this.world.nodePt(def.loadNode).y,
          ) <= 50
        rt.loaderPos = keepAnchor && ex?.anchor ? ex.anchor : this.loaderPosFor(ret)
        rt.haul = haul
        rt.ret = ret
        rt.loadNode = def.loadNode
        rt.dumpNode = def.dumpNode
        const prevLoader = rt.loaderId
        rt.loaderId = def.loaderId
        if (ex && ex.behavior === 'loader' && !keepAnchor) {
          ex.anchor = rt.loaderPos
          ex.pos = { ...rt.loaderPos }
          ex.heading = (pointAt(ret, ret.lengthM).headingDeg + 90) % 360
        }
        if (prevLoader && prevLoader !== def.loaderId)
          movedOut.push({ unitId: prevLoader, from: rt.loaderPos, ret })
      }
      rt.def = def
      rt.active = def.active
    }

    // fleet yang dihapus, dan alias yang tidak lagi dirujuk truk mana pun
    const referenced = new Set<string>()
    for (const u of this.units.values()) {
      if (u.fleetId) referenced.add(u.fleetId)
      if (u.pendingFleetId) referenced.add(u.pendingFleetId)
    }
    for (const id of [...this.fleets.keys()]) {
      if (isAlias(id) ? !referenced.has(id) : !seen.has(id)) this.fleets.delete(id)
    }

    // excavator lama yang tergantikan dan masih di titik muat: kembali ke titik muat fleet lain miliknya (yang
    // tidak sedang dipakai), kalau tidak ada digeser ke samping supaya tidak menumpuk dengan penggantinya
    for (const m of movedOut) {
      const old = this.units.get(m.unitId)
      if (old?.behavior !== 'loader' || !old.anchor) continue
      if (Math.hypot(old.anchor.x - m.from.x, old.anchor.y - m.from.y) > 10) continue
      const home = this.fleetOfLoader(old.id)
      const homeFree = home && !home.active && home.loaderPos !== m.from
      const to = homeFree ? home.loaderPos : this.loaderPosFor(m.ret, 40)
      old.anchor = to
      old.pos = { ...to }
    }

    // excavator yang di sinkron ini baru jadi alat muat fleet aktif: mulai kerja (kecuali dipegang operator)
    for (const f of this.fleets.values()) {
      if (isAlias(f.id) || !f.active || !f.loaderId || activeLoaderBefore.has(f.loaderId)) continue
      const ex = this.units.get(f.loaderId)
      if (ex && ex.phase === 'standby' && !this.operatorHeld(ex)) {
        ex.ignition = true
        this.setOpStatus(ex, 'operating', null)
        ex.phase = 'work'
      }
    }
  }

  private crew(t: number): 'A' | 'B' {
    return shiftAtIn(this.schedule, new Date(t)).code === 'DS' ? 'A' : 'B'
  }

  /** Fleet dump truck dari data (assignment terbuka), cadangan `units.json` kalau unit tidak ada di data. */
  private assignedFleet(m: UnitMaster): string | null {
    return m.id in this.world.assignments ? (this.world.assignments[m.id] ?? null) : m.fleet_id
  }

  private setupUnits() {
    const crew = this.crew(this.simTime)
    let idx = 0
    for (const m of this.world.units) {
      const model = this.world.models.get(m.model_id)
      const rng = Rng.fromKey(this.opts.seed, m.id)
      const opId = m.operators[crew]
      const prof = opId ? this.world.operators.get(opId)?.sim_profile : undefined
      const hauler = isHauler(m.class)
      const fleetId = hauler ? this.assignedFleet(m) : m.fleet_id
      // breakdown/scrap/demob diam di workshop; alat diam (tower light, genset, pompa, kompresor) di tempatnya;
      // unit support yang standby di awal juga diam. Sisanya bergerak sesuai kelas (docs/07-simulator.md).
      const behavior: Behavior =
        m.initial.status === 'breakdown'
          ? 'parked'
          : hauler
            ? fleetId
              ? 'truck'
              : 'parked'
            : m.class === 'excavator' || (m.class === 'wheel_loader' && fleetId)
              ? 'loader'
              : m.role === 'mechanic' ||
                  STATIONARY_CLASSES.has(m.class) ||
                  STATIONARY_MODELS.has(m.model_id) ||
                  m.initial.status !== 'operating'
                ? 'parked'
                : m.class === 'dozer'
                  ? 'dozer'
                  : 'patrol'
      const u: SimUnit = {
        id: m.id,
        cls: m.class,
        modelId: m.model_id,
        deviceId: m.devices.gps_imei,
        behavior,
        rng,
        pos: this.world.nodePt(m.initial.node),
        heading: rng.range(0, 360),
        path: null,
        d: 0,
        v: 0,
        stopAt: null,
        lane: 6,
        phase: 'parked',
        resume: null,
        phaseUntil: 0,
        status: m.initial.status,
        reason: m.initial.reason_code,
        loaded: false,
        payload: 0,
        fuelLevel: 0,
        tankL: model?.tank_l ?? 400,
        totalizer: rng.range(20_000, 160_000),
        hm: m.hm_start,
        ignition: true,
        operatorId: opId ?? null,
        compliance: prof?.speed_compliance ?? 0.95,
        aggressive: prof?.driving_style === 'agresif',
        moodFactor: 0.95,
        moodUntil: 0,
        fleetId,
        pendingFleetId: undefined,
        ishomaGroup: (idx % 2) as 0 | 1,
        ishomaPending: false,
        lastEmit: 0,
        emitOffset: (idx * 137) % (this.opts.emitIntervalS * 1000),
        offlineUntil: 0,
        buffer: [],
        tablet: false,
        held: false,
        waypoints: [],
        wpIndex: 0,
        homeNode: m.initial.node,
        patrolKmh: [15, 25],
        autoRepairAt: 0,
        repairSince: 0,
        anchor: null,
        simSession: null,
        simLoginAt: null,
      }
      u.fuelLevel = u.tankL * rng.range(0.4, 0.95)
      // titik buang khusus yang tersimpan di DB (Assign sebelum simulator restart)
      const ov = hauler && fleetId ? this.world.dumpOverrides[m.id] : undefined
      if (ov && fleetId) u.dumpOverride = { fleetId, node: ov }
      this.units.set(u.id, u)
      idx++
    }

    for (const u of this.units.values()) this.placeInitial(u)
  }

  /** Posisi awal: truk disebar di sepanjang siklus fleet (fase acak), bukan numpuk di titik muat. */
  private placeInitial(u: SimUnit) {
    const rng = u.rng
    if (u.behavior === 'truck' && u.fleetId) {
      const f = this.fleets.get(u.fleetId)
      if (!f) return
      // mulai shift kosong, tersebar di jalur kembali (hot seat di posisi masing-masing)
      const p = this.legs(u, f).ret
      u.path = p
      u.d = rng.range(40, Math.max(60, p.lengthM - 200))
      u.loaded = false
      u.payload = 0
      u.resume = 'to_loader'
      u.phase = 'shift_start'
      this.syncPos(u)
      return
    }
    if (u.behavior === 'loader') {
      const f = this.fleetOfLoader(u.id)
      if (f) {
        u.anchor = f.loaderPos
        u.pos = { ...f.loaderPos }
        u.heading = (pointAt(f.ret, f.ret.lengthM).headingDeg + 90) % 360
      }
      u.phase = 'shift_start'
      u.resume = 'work'
      if (f && !f.active) {
        u.ignition = false
        u.resume = 'standby'
      }
      return
    }
    if (u.behavior === 'dozer') {
      const base = u.pos
      u.anchor = base
      const ang = rng.range(0, Math.PI * 2)
      const far = { x: base.x + Math.cos(ang) * 45, y: base.y + Math.sin(ang) * 45 }
      u.path = straightPath(`${u.id}:push`, base, far, { speedLimitKmh: 6 })
      u.lane = 0
      u.patrolKmh = [3, 6]
      u.phase = 'shift_start'
      u.resume = 'work'
      this.syncPos(u)
      return
    }
    if (u.behavior === 'patrol') {
      const plans: Record<string, { wp: string[]; kmh: [number, number] }> = {
        'GR-01': { wp: ['J2', 'ROM', 'J3', 'PU_TOP', 'PU_WEST', 'J3'], kmh: [8, 10] },
        'WT-01': { wp: ['J3', 'DT_IN', 'J2', 'J1', 'J2'], kmh: [18, 25] },
        'FT-01': { wp: ['FS', 'LP01', 'FS', 'LP03', 'FS', 'LP02', 'FS', 'LP04'], kmh: [20, 30] },
        'LV-01': {
          wp: ['OFF', 'PU_TOP', 'LP01', 'PU_TOP', 'LP02', 'PU_WEST', 'J3', 'PS_TOP', 'LP03', 'J2'],
          kmh: [25, 35],
        },
      }
      const plan = plans[u.id] ?? this.patrolPlan(u)
      u.waypoints = plan.wp
      u.patrolKmh = plan.kmh
      u.wpIndex = 0
      u.phase = 'shift_start'
      u.resume = 'patrol'
      return
    }
    // parked: truk cadangan (DT-108, DT-214, DT-305, DT-306) di PARK, LV-02 di Workshop, alat diam di tempatnya.
    // Genset yang beroperasi tetap hidup (listrik kantor/FS/workshop); tower light hidup di shift malam (`updateUnit`).
    u.phase = 'parked'
    u.ignition = u.cls === 'genset' && u.status === 'operating'
    u.lane = 0
  }

  /**
   * Rute patroli unit support tanpa rencana tetap (profil selain bka): grader, compactor, water truck menyusuri
   * jalan angkut (simpang, checkpoint, mulut pit); fuel truck bolak-balik FS ke front alat muat fleet aktif;
   * LV dan manhaul antara kantor, workshop, dan pit; truk servis antara workshop dan pit.
   * Node dipilih dengan RNG terpisah per unit supaya gerak unit lain tidak bergeser.
   */
  private patrolPlan(u: SimUnit): { wp: string[]; kmh: [number, number] } {
    const r = Rng.fromKey(this.opts.seed, `${u.id}:plan`)
    const nodes = [...this.world.graph.nodes.values()]
    const of = (...kinds: string[]) => nodes.filter((n) => kinds.includes(n.kind)).map((n) => n.id)
    const pick = (list: string[]) => list[r.int(0, Math.max(0, list.length - 1))] ?? u.homeNode
    const has = (id: string) => this.world.graph.nodes.has(id)
    const base = (id: string) => (has(id) ? id : u.homeNode)
    const road = of('junction', 'checkpoint', 'pit_exit')
    const pits = of('pit_exit', 'loading_point')
    switch (u.cls) {
      case 'grader':
        return { wp: [u.homeNode, pick(road), pick(road)], kmh: [8, 10] }
      case 'compactor':
        return { wp: [u.homeNode, pick(road), pick(road)], kmh: [6, 8] }
      case 'water_truck':
        return { wp: [u.homeNode, pick(road), pick(road), pick(road)], kmh: [18, 25] }
      case 'fuel_truck': {
        const fronts = [...new Set([...this.fleets.values()].filter((f) => f.active).map((f) => f.loadNode))]
        const a = pick(fronts.length > 0 ? fronts : pits)
        const b = pick(fronts.length > 0 ? fronts : pits)
        return { wp: [base('FS'), a, base('FS'), b], kmh: [20, 30] }
      }
      case 'light_vehicle':
        return { wp: [base('OFF'), pick(pits), pick(pits), base('WS')], kmh: [25, 35] }
      case 'manhaul':
        return { wp: [base('OFF'), pick(of('pit_exit')), base('WS')], kmh: [20, 30] }
      default:
        return { wp: [base('WS'), pick(pits), base('WS')], kmh: [15, 25] }
    }
  }

  private nominalPayload(u: SimUnit): number {
    const f = u.fleetId ? this.fleets.get(u.fleetId) : null
    return this.world.payload(u.modelId, f?.def.material ?? '')
  }

  private syncPos(u: SimUnit) {
    if (!u.path) return
    const p = pointAt(u.path, u.d, u.lane)
    u.pos = { x: p.x, y: p.y }
    if (u.v > 0.2 || u.d < 1) u.heading = p.headingDeg
  }

  // -------------------------------------------------------------- operator

  /** Ubah status yang di dunia nyata diinput operator lewat tablet. */
  private setOpStatus(u: SimUnit, status: UnitStatus, reason: string | null) {
    if (u.status === status && u.reason === reason) return
    u.status = status
    u.reason = reason
    if (u.tablet) return // operator asli yang menekan tombol di tablet
    this.sink.ops({
      type: 'status_set',
      ts: new Date(this.simTime).toISOString(),
      actor: 'sim_operator',
      unitId: u.id,
      status,
      reasonCode: reason,
      source: 'tablet',
    })
  }

  /**
   * Unit dipegang operator asli (tablet terpasang) atau ditahan tanpa operator: simulator tidak memulai
   * aksi operator sendiri (serah terima shift, ISHOMA, berhenti saat hujan, menyalakan alat muat, resume).
   */
  private operatorHeld(u: SimUnit): boolean {
    return u.tablet || u.held
  }

  private interrupt(u: SimUnit, phase: Phase, until: number) {
    if (u.phase !== phase && !INTERRUPTED.includes(u.phase)) u.resume = u.phase
    u.phase = phase
    u.phaseUntil = until
  }

  /** Yang sedang dikerjakan unit, juga selama berhenti sementara. */
  private doing(u: SimUnit): Phase | null {
    return INTERRUPTED.includes(u.phase) ? u.resume : u.phase
  }

  private resumeWork(u: SimUnit) {
    u.parkReason = null
    u.parkHoldMs = undefined
    u.phase = u.resume ?? (u.behavior === 'truck' ? 'to_loader' : u.behavior === 'patrol' ? 'patrol' : 'work')
    u.resume = null
    u.phaseUntil = 0
    u.ignition = true
    if (u.behavior === 'truck' && u.phase === 'to_loader') {
      // path lama bisa berakhir di tujuan perintah go_to (mis. PARK): rencanakan ulang ke alat muat fleet
      const f = u.fleetId ? this.fleets.get(u.fleetId) : null
      if (!u.path || (f && u.path.toNode !== f.loadNode)) this.routeToLoader(u)
    }
  }

  // ------------------------------------------------------------------- step

  /** Majukan simulasi dt detik (langkah fisika 1 detik). */
  advance(seconds: number) {
    for (let i = 0; i < seconds; i++) this.tick(1)
  }

  private tick(dt: number) {
    this.simTime += dt * 1000
    const t = this.simTime
    this.scheduleShift(t)
    this.runSimLogins(t)
    if (this.opts.randomWeather) this.maybeWeather(t)
    if (this.pendingOrders.length > 0) this.processOrders(t)
    if (this.scenarioSteps.length > 0) this.runSteps(t)

    // pemimpin per path untuk jarak aman
    // unit yang berhenti karena interupsi menepi ke bahu jalan (jalan hauling 25 sampai 30 m), tidak menghalangi
    const PULLED_OVER: Phase[] = ['ishoma', 'standby', 'breakdown', 'idle_stop', 'shift_start', 'parked']
    const byPath = new Map<string, SimUnit[]>()
    for (const u of this.units.values()) {
      if (!u.path) continue
      if (PULLED_OVER.includes(u.phase) && u.v === 0) continue
      const list = byPath.get(u.path.id) ?? []
      list.push(u)
      byPath.set(u.path.id, list)
    }
    const leaderOf = new Map<string, SimUnit>()
    for (const list of byPath.values()) {
      list.sort((a, b) => a.d - b.d)
      for (let i = 0; i < list.length - 1; i++) leaderOf.set((list[i] as SimUnit).id, list[i + 1] as SimUnit)
    }

    for (const u of this.units.values()) {
      this.updateUnit(u, dt, leaderOf.get(u.id) ?? null)
      this.updateFuel(u, dt)
      if (u.ignition) u.hm += dt / 3600
      if (this.opts.randomEvents) this.maybeDms(u)
      this.maybeEmit(u)
    }
    this.processDumps()
  }

  private scheduleShift(t: number) {
    const key = this.shiftKey(t)
    if (key !== this.currentShiftKey) {
      this.currentShiftKey = key
      this.idleEventsShift.clear()
      const crew = this.crew(t)
      for (const u of this.units.values()) {
        const session = this.sessionUnits.has(u.id) && !u.tablet
        const wasHeld = u.held
        // operator lama logout tepat di pergantian shift (unit ditahan/bertablet tidak punya sesi simulasi)
        if (session && u.simSession) {
          this.emitSession(u, 'logout', u.simSession)
          u.simSession = null
        }
        // unit ditahan dilepas ke simulator, operator crew berikutnya login seperti biasa
        if (wasHeld) this.releaseHeld(u, t)
        if (session) u.simLoginAt = t + this.loginDelay(u.id, key)
        const m = this.world.units.find((x) => x.id === u.id)
        u.operatorId = m?.operators[crew] ?? null
        const prof = u.operatorId ? this.world.operators.get(u.operatorId)?.sim_profile : undefined
        u.compliance = prof?.speed_compliance ?? 0.95
        u.aggressive = prof?.driving_style === 'agresif'
        if (wasHeld) continue
        if (u.phase === 'parked' || u.phase === 'breakdown') continue
        // unit bertablet: serah terima lewat login tablet operator asli, bukan jeda otomatis
        if (u.tablet) continue
        // serah terima di parkir (site jalan panjang, truk kosong) atau di tempat (hot seat) + P2H: standby S04 30 menit
        if (this.standbyAtPark(u)) this.parkForStandby(u, 'S04', 30 * MIN)
        else this.interrupt(u, 'shift_start', t + 30 * MIN)
      }
    }
    // ISHOMA bergilir per grup, jam mulai dari versi jadwal yang berlaku untuk shift ini
    const s = shiftAtIn(this.schedule, new Date(t))
    const ish = this.world.cfg.schedule.ishoma.find((x) => x.shift === s.code)
    if (!ish) return
    const w = this.ishomaWindow(s, ish.duration_min * ish.staggered_groups)
    const rel = w ? Math.floor((t - w.start.getTime()) / MIN) : Number.NEGATIVE_INFINITY
    const open = w !== null && t < w.end.getTime()
    for (const u of this.units.values()) {
      if (this.operatorHeld(u)) {
        // operator asli yang memutuskan istirahat (lewat Ganti status di tablet)
        u.ishomaPending = false
        continue
      }
      if (u.behavior === 'parked' || u.phase === 'breakdown' || u.phase === 'parked') continue
      const groupStart = u.ishomaGroup * ish.duration_min
      const inWindow = open && rel >= groupStart && rel < groupStart + ish.duration_min
      if (inWindow && u.phase !== 'ishoma' && !u.ishomaPending && rel - groupStart < 2) u.ishomaPending = true
      if (!inWindow) u.ishomaPending = false
      const parkBreak = u.parkReason === 'S03' && (u.phase === 'standby' || u.phase === 'travel')
      if (!inWindow && (u.phase === 'ishoma' || parkBreak)) {
        u.ishomaPending = false
        this.setOpStatus(u, 'operating', null)
        this.resumeWork(u)
      }
    }
  }

  /** Jendela ISHOMA shift `s`, di-cache per shift + jadwal (dihitung tiap tick). */
  private ishomaWindow(
    s: ReturnType<typeof shiftAtIn>,
    windowMin: number,
  ): { start: Date; end: Date } | null {
    const key = `${s.shiftDate}:${s.code}:${s.start.getTime()}:${windowMin}`
    const c = this.ishomaCache
    if (c && c.key === key && c.schedule === this.schedule) return c.w
    const w = ishomaWindowFor(this.schedule, s, windowMin)
    this.ishomaCache = { key, schedule: this.schedule, w }
    return w
  }

  private maybeWeather(t: number) {
    // hujan sore sekali-sekali (Okt sampai Mar)
    const hour = Math.floor(siteMinuteOfDay(new Date(t)) / 60)
    if (this.weather === 'cerah' && hour >= 14 && hour < 17 && this.worldRng.chance(1 / (3 * 3600 * 3))) {
      this.applyWeather('hujan_ringan')
    } else if (this.weather.startsWith('hujan') && this.worldRng.chance(1 / 3600)) {
      this.applyWeather('cerah')
    }
  }

  applyWeather(c: WeatherCondition) {
    const wasRain = this.weather.startsWith('hujan')
    this.weather = c
    const rain = c.startsWith('hujan')
    for (const u of this.units.values()) {
      if (this.operatorHeld(u) || u.phase === 'parked' || u.phase === 'breakdown') continue
      if (rain && u.phase !== 'standby') {
        this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
        this.setOpStatus(u, 'standby', 'S01')
      } else if (!rain && wasRain && u.phase === 'standby' && u.reason === 'S01') {
        this.setOpStatus(u, 'operating', null)
        this.resumeWork(u)
      }
    }
    if (!rain && wasRain) this.slipperyUntil = this.simTime + 15 * MIN
  }

  // ----------------------------------------------------------- per unit

  private cruiseKmh(u: SimUnit): number {
    const t = this.simTime
    if (!u.path) return 0
    const forced = u as SimUnit & { forceKmh?: number; forceUntil?: number }
    if (forced.forceUntil && t < forced.forceUntil && forced.forceKmh) return forced.forceKmh
    const here = pointAt(u.path, u.d)
    const m = this.model(u)
    const fallback = u.behavior === 'patrol' || u.behavior === 'dozer' ? u.patrolKmh[1] : 30
    let kmh = gradeSpeedKmh(m.speed, here.seg.gradePct, u.loaded, fallback)
    if (u.behavior === 'patrol' || u.behavior === 'dozer')
      kmh = Math.min(kmh, u.patrolKmh[0] + (u.patrolKmh[1] - u.patrolKmh[0]) * 0.6)

    // suasana hati operator: sesekali yang agresif melewati batas
    if (t >= u.moodUntil) {
      u.moodUntil = t + u.rng.range(3, 8) * MIN
      const pushy = u.aggressive && u.rng.chance(0.008)
      u.moodFactor = pushy ? u.compliance : Math.min(u.compliance, u.rng.range(0.9, 0.98))
    }
    // operator melihat rambu di depan: batas jalan & zona sampai 80 m ke depan, ngerem tepat waktu
    const slip = t < this.slipperyUntil ? 0.75 : 1
    const prof = this.limitProfile(u.path)
    let allowed = Number.POSITIVE_INFINITY
    for (let ahead = 0; ahead <= 80; ahead += 10) {
      const i = Math.floor((u.d + ahead) / 10)
      if (i >= prof.length) break
      const lim = (prof[i] as number) * slip * u.moodFactor
      const reach = ahead <= 10 ? lim : Math.sqrt((lim / 3.6) ** 2 + 2 * 0.6 * (ahead - 10)) * 3.6
      allowed = Math.min(allowed, reach)
    }
    return Math.min(kmh, allowed)
  }

  private readonly limitCache = new Map<string, number[]>()

  /** Batas speed (jalan & zona) tiap 10 m sepanjang path. Di-cache per path, dikosongkan saat geofence berubah. */
  private limitProfile(path: Path): number[] {
    let prof = this.limitCache.get(path.id)
    if (prof) return prof
    prof = []
    const signs = this.world.speedSigns.length > 0 ? signsBySegment(this.world.speedSigns) : null
    for (let d = 0; d <= path.lengthM + 10; d += 10) {
      let lim = Number.POSITIVE_INFINITY
      for (const off of [0, 5]) {
        const at = pointAt(path, d + off)
        const zone = this.world.geofences.zoneLimit(this.world.geofences.containing({ x: at.x, y: at.y }))
        // rambu batas speed menggantikan batas ruas (sama dengan interpreter worker)
        const e = signs ? edgeAt(this.world.graph, path, d + off) : null
        const list = e ? signs?.get(e.edgeId) : undefined
        const sign = e && list ? signLimit(list, e.edgeId, e.offsetM, e.dir) : null
        lim = Math.min(lim, sign?.kmh ?? at.seg.speedLimitKmh, zone?.kmh ?? Number.POSITIVE_INFINITY)
      }
      prof.push(lim)
    }
    if (this.limitCache.size > 500) this.limitCache.clear()
    this.limitCache.set(path.id, prof)
    return prof
  }

  /** Geofence berubah (editor/skenario): hitung ulang profil batas speed. */
  invalidateLimits() {
    this.limitCache.clear()
  }

  private move(u: SimUnit, dt: number, leader: SimUnit | null, cruise?: number) {
    if (!u.path) return false
    const r = step({
      path: u.path,
      d: u.d,
      v: u.v,
      dt,
      cruiseKmh: cruise ?? this.cruiseKmh(u),
      stopAt: u.stopAt,
      leaderD: leader ? leader.d : null,
      leaderStopped: leader ? leader.v < 0.3 : false,
      loaded: u.loaded,
    })
    u.d = r.d
    u.v = r.v
    this.syncPos(u)
    return r.arrived
  }

  private halt(u: SimUnit, dt: number) {
    // berhenti halus di tempat
    if (u.v > 0 && u.path) {
      u.v = Math.max(0, u.v - 2 * dt)
      u.d = Math.min(u.path.lengthM, u.d + u.v * dt)
      this.syncPos(u)
    } else u.v = 0
  }

  private updateUnit(u: SimUnit, dt: number, leader: SimUnit | null) {
    const t = this.simTime
    switch (u.phase) {
      case 'shift_start':
        this.setOpStatus(u, 'standby', 'S04')
        this.halt(u, dt)
        // operator asli / unit ditahan: cuma berhenti, jalan lagi menunggu perintah dari tablet
        if (this.operatorHeld(u)) return
        if (t >= u.phaseUntil && u.phaseUntil > 0) {
          this.setOpStatus(u, 'operating', null)
          this.resumeWork(u)
        } else if (u.phaseUntil === 0) u.phaseUntil = t + 30 * MIN
        return
      case 'standby':
      case 'idle_stop':
        this.halt(u, dt)
        if (t >= u.phaseUntil) {
          if (u.phase === 'standby') this.setOpStatus(u, 'operating', null)
          this.resumeWork(u)
        }
        return
      case 'ishoma':
        this.halt(u, dt)
        u.ignition = false
        return
      case 'breakdown':
        this.halt(u, dt)
        u.ignition = repairTestRun(t, u.repairSince)
        if (u.autoRepairAt > 0 && t >= u.autoRepairAt && !u.tablet && !u.held) {
          u.autoRepairAt = 0
          this.sink.ops({
            type: 'breakdown_updated',
            ts: new Date(t).toISOString(),
            actor: 'sim_operator',
            unitId: u.id,
            breakdownId: null,
            status: 'resolved',
          })
          this.repair(u)
        }
        return
      case 'parked':
        u.v = 0
        // tower light yang dipakai (status Operasi) cuma menyala di shift malam
        if (u.cls === 'tower_light' && u.status === 'operating')
          u.ignition = this.currentShiftKey.endsWith(':NS')
        return
      default:
        break
    }

    if (this.opts.randomEvents) {
      this.maybeRandomEvent(u)
      // breakdown / idle acak baru terjadi: jangan lanjutkan logika kerja di tick yang sama
      if ((u.phase as Phase) === 'breakdown' || (u.phase as Phase) === 'idle_stop') return
    }
    if (u.ishomaPending && this.safeToBreak(u)) {
      u.ishomaPending = false
      if (this.standbyAtPark(u)) {
        this.parkForStandby(u, 'S03', null)
        return
      }
      this.interrupt(u, 'ishoma', Number.POSITIVE_INFINITY)
      this.setOpStatus(u, 'standby', 'S03')
      return
    }

    switch (u.behavior) {
      case 'truck':
        this.updateTruck(u, dt, leader)
        return
      case 'loader':
        this.updateLoader(u)
        return
      case 'dozer':
        this.updateDozer(u, dt)
        return
      case 'patrol':
        this.updatePatrol(u, dt, leader)
        return
      case 'parked':
        if (u.phase === 'travel') return this.updateTravel(u, dt, leader)
        if (u.phase === 'to_loader' || u.phase === 'queue_load' || u.phase === 'haul')
          return this.updateTruck(u, dt, leader)
        return
    }
  }

  /** Truk kosong di site `schedule.standby_at_park`: Standby (ISHOMA, serah terima) di Parkir Unit, bukan di jalan. */
  private standbyAtPark(u: SimUnit): boolean {
    return (
      this.world.cfg.schedule.standby_at_park === true &&
      u.behavior === 'truck' &&
      !u.loaded &&
      this.world.graph.nodes.has('PARK')
    )
  }

  /** Jalan ke PARK (status tetap Operasi selama jalan), Standby `reason` saat tiba (lihat `arrive`). */
  private parkForStandby(u: SimUnit, reason: string, holdMs: number | null) {
    u.parkReason = reason
    u.parkHoldMs = holdMs ?? undefined
    this.goTo(u, 'PARK', 'standby')
  }

  private safeToBreak(u: SimUnit) {
    if (u.behavior !== 'truck') return true
    return !u.loaded && (u.phase === 'to_loader' || u.phase === 'queue_load')
  }

  private maybeRandomEvent(u: SimUnit) {
    const t = this.simTime
    if (u.tablet || u.held || (u.behavior !== 'truck' && u.behavior !== 'loader')) return
    if (u.status !== 'operating' && u.status !== 'delay') return
    const mtbf = this.model(u).mtbf_h ?? 150
    if (t - this.lastRandomBreakdown > 30 * MIN && u.rng.chance(1 / (mtbf * 3600))) {
      this.lastRandomBreakdown = t
      const cats = this.world.breakdownCategories
      const cat = u.rng.weighted(
        cats.map((c) => ({ item: c, weight: u.behavior === 'truck' ? c.weight_truck : c.weight_loader })),
      )
      u.autoRepairAt = t + u.rng.range(cat.mttr_min[0], cat.mttr_min[1]) * MIN + 20 * MIN
      this.reportBreakdown(u, cat.code)
      return
    }
    // idle acak 2 sampai 3 kali per shift di seluruh armada
    const key = this.currentShiftKey
    const n = this.idleEventsShift.get(key) ?? 0
    if (
      u.behavior === 'truck' &&
      n < 3 &&
      u.phase === 'to_loader' &&
      u.d > 200 &&
      u.rng.chance(1 / (26 * 4 * 3600))
    ) {
      this.idleEventsShift.set(key, n + 1)
      this.interrupt(u, 'idle_stop', t + u.rng.range(6, 10) * MIN)
    }
  }

  /**
   * Dashcam (DMS) sesekali mendeteksi operator lelah saat unit berjalan: per jam unit bergerak sekitar 1/40
   * tanda lelah dan 1/200 mengantuk (beberapa alert per shift untuk seluruh site). Cuma data mentah; alert dari worker.
   */
  private maybeDms(u: SimUnit) {
    if (u.dms || !this.dashcamUnits.has(u.id) || !u.ignition || u.v < 3) return
    if (u.status !== 'operating' && u.status !== 'delay') return
    const p = this.dmsRng.next()
    if (p < 1 / (200 * 3600)) u.dms = 'drowsy'
    else if (p < 1 / (40 * 3600)) u.dms = 'fatigue'
  }

  /** Operator tiruan melapor breakdown dari tablet. */
  private reportBreakdown(u: SimUnit, categoryCode: string) {
    this.leaveQueues(u)
    this.interrupt(u, 'breakdown', Number.POSITIVE_INFINITY)
    u.ignition = false
    u.status = 'breakdown'
    // perbaikan otomatis tanpa LV: anggap mekanik mulai bekerja 20 menit setelah lapor (sama dengan buffer autoRepairAt)
    u.repairSince = u.autoRepairAt > 0 ? this.simTime + 20 * MIN : 0
    const [lon, lat] = this.world.proj.toLonLat(u.pos.x, u.pos.y)
    this.sink.ops({
      type: 'breakdown_reported',
      ts: new Date(this.simTime).toISOString(),
      actor: 'sim_operator',
      unitId: u.id,
      breakdownId: null,
      categoryCode,
      note: null,
      lon,
      lat,
    })
  }

  repair(u: SimUnit) {
    if (u.phase !== 'breakdown') return
    u.autoRepairAt = 0
    u.repairSince = 0
    u.ignition = false
    u.status = 'breakdown'
    if (u.tablet) {
      // operator asli: setelah perbaikan menunggu Mulai kerja (Standby S06), worker mencatat statusnya
      u.v = 0
      this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
      this.setOpStatus(u, 'standby', READY_REASON)
      return
    }
    if (u.held) {
      // unit tanpa operator (sesi tablet ditutup saat perbaikan selesai, atau ditinggal operator saat rusak): tetap
      // parkir Standby due to Ready (S14) sampai operator login, bukan jalan tanpa operator.
      // Status S14 dicatat worker (statusAfterRepair), simulator tidak mengirim status_set.
      u.v = 0
      this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
      u.status = 'standby'
      u.reason = READY_NO_OPERATOR_REASON
      return
    }
    this.setOpStatus(u, 'operating', null)
    this.resumeWork(u)
  }

  private leaveQueues(u: SimUnit) {
    for (const f of this.fleets.values()) {
      f.queue = f.queue.filter((x) => x !== u.id)
      if (f.loading === u.id) f.loading = null
    }
    for (const d of this.dumps.values()) {
      d.queue = d.queue.filter((x) => x !== u.id)
      d.occupants = d.occupants.filter((x) => x !== u.id)
    }
  }

  // --------------------------------------------------------------- truck

  /** Path antar simpul, null kalau tidak tersambung di graf. */
  private tryRoute(from: string, to: string): Path | null {
    try {
      return this.world.routePath(from, to)
    } catch {
      return null
    }
  }

  /**
   * Titik buang + jalur angkut + jalur kembali truk di fleet `f`: titik buang khusus (Assign) kalau ada dan
   * berlaku di fleet ini, selain itu jalur fleet. Titik buang khusus dari fleet lain (truk sudah pindah) dibuang.
   */
  private legs(u: SimUnit, f: FleetRt): { dumpNode: string; haul: Path; ret: Path } {
    const o = u.dumpOverride
    if (o && o.fleetId !== baseFleetId(f.id)) u.dumpOverride = null
    else if (o && o.node !== f.dumpNode) {
      const haul = this.tryRoute(f.loadNode, o.node)
      const ret = this.tryRoute(o.node, f.loadNode)
      if (haul && ret) {
        this.ensureDump(o.node)
        return { dumpNode: o.node, haul, ret }
      }
      // jalan putus (Site Editor): kembali ke titik buang fleet
      u.dumpOverride = null
    }
    return { dumpNode: f.dumpNode, haul: f.haul, ret: f.ret }
  }

  /** Simpan titik buang khusus truk untuk fleet sekarang (Next to dump / Dumping langsung). */
  private setDumpOverride(u: SimUnit, node: string) {
    if (!u.fleetId) return
    u.dumpOverride = { fleetId: baseFleetId(u.fleetId), node }
  }

  /**
   * Belok ke simpul `node` dari posisi sekarang: lewat simpul di depan pada path sekarang yang paling dekat total
   * jaraknya, tanpa lompat posisi. Simpul dicari dari titik path, jadi path hasil sambungan (tanpa daftar ruas) juga bisa.
   */
  private rerouteTo(u: SimUnit, node: string) {
    const cur = u.path
    if (cur) {
      let best: { cost: number; i: number; id: string; rest: Path | null } | null = null
      for (let i = pointAt(cur, u.d).segIndex + 1; i < cur.pts.length; i++) {
        const n = this.world.graph.nearestNode(cur.pts[i] as XY)
        if (!n || n.distanceM > 0.5) continue
        const rest = n.id === node ? null : this.tryRoute(n.id, node)
        if (n.id !== node && !rest) continue
        const cost = (cur.cum[i] as number) - u.d + (rest?.lengthM ?? 0)
        if (!best || cost < best.cost) best = { cost, i, id: n.id, rest }
      }
      if (best) {
        const end = best.i + 1
        const prefix: Path = {
          ...cur,
          pts: cur.pts.slice(0, end),
          cum: cur.cum.slice(0, end),
          segs: cur.segs.slice(0, best.i),
          cornerKmh: cur.cornerKmh.slice(0, end),
          lengthM: cur.cum[best.i] as number,
          toNode: best.id,
        }
        u.path = splicePath(`${u.id}:turn:${Math.round(this.simTime / 1000)}`, prefix, u.d, true, best.rest)
        u.d = 0
        return
      }
    }
    const next = this.tryRoute(this.anchorNode(u), node)
    if (next) u.path = this.continuePath(u, next)
  }

  private routeToLoader(u: SimUnit) {
    const f = u.fleetId ? this.fleets.get(u.fleetId) : null
    if (!f) {
      this.goTo(u, 'PARK', 'standby')
      return
    }
    const from = this.anchorNode(u)
    const legs = this.legs(u, f)
    const next = from === legs.dumpNode ? legs.ret : this.world.routePath(from, f.loadNode)
    u.path = this.continuePath(u, next)
    u.stopAt = null
    u.phase = 'to_loader'
  }

  /** Node acuan untuk merencanakan rute dari posisi sekarang (ujung path, atau node terdekat). */
  private anchorNode(u: SimUnit): string {
    if (u.path?.toNode) return u.path.toNode
    return this.world.graph.nearestNode(u.pos)?.id ?? u.homeNode
  }

  /** Lanjutkan dari posisi sekarang menuju ujung path, lalu ikut path berikutnya (tanpa lompat). */
  private continuePath(u: SimUnit, next: Path): Path {
    if (!u.path || u.path.lengthM === 0) {
      u.d = 0
      return next
    }
    if (u.d >= u.path.lengthM - 1) {
      u.d = 0
      return next
    }
    const p = splicePath(`${u.id}:${next.id}:${Math.round(this.simTime / 1000)}`, u.path, u.d, true, next)
    u.d = 0
    return p
  }

  private updateTruck(u: SimUnit, dt: number, leader: SimUnit | null): void {
    const f = u.fleetId ? this.fleets.get(u.fleetId) : null
    switch (u.phase) {
      case 'to_loader': {
        if (!f || !u.path) {
          this.routeToLoader(u)
          return
        }
        // titik muat fleet berubah: rencanakan ulang (truk bertablet menunggu perintah penyegaran diterima)
        if (u.path.toNode !== f.loadNode && !this.operatorHeld(u)) {
          this.leaveQueues(u)
          this.routeToLoader(u)
          return
        }
        const wait = (u as SimUnit & { waitUntil?: number }).waitUntil ?? 0
        if (wait > 0 && this.simTime >= wait) {
          ;(u as SimUnit & { waitUntil?: number }).waitUntil = 0
          u.stopAt = null
        }
        const remain = u.path.lengthM - u.d
        if (u.path.toNode === f.loadNode && remain < 160) {
          if (!f.queue.includes(u.id)) f.queue.push(u.id)
          u.phase = 'queue_load'
        }
        this.move(u, dt, leader)
        return
      }
      case 'queue_load': {
        if (!f || !u.path) {
          this.routeToLoader(u)
          return
        }
        if (u.path.toNode !== f.loadNode && !this.operatorHeld(u)) {
          this.leaveQueues(u)
          this.routeToLoader(u)
          return
        }
        const ex = (f.loaderId ? this.units.get(f.loaderId) : undefined) as
          | (SimUnit & { cleanUntil?: number })
          | undefined
        // fleet dikunci front (tanpa unit excavator): front selalu siap memuat
        const loaderUp = !f.loaderId || (ex?.phase === 'work' && (ex.cleanUntil ?? 0) <= this.simTime)
        // antrian bisa terhapus (ditahan, breakdown lalu diperbaiki): masuk lagi ke ekor antrian
        if (!f.queue.includes(u.id)) f.queue.push(u.id)
        const waiting = f.queue.filter((x) => x !== f.loading)
        const k = waiting.indexOf(u.id)
        if (k === 0 && f.loading === null && loaderUp) {
          f.loading = u.id
          u.phase = 'spot'
          u.stopAt = null
          const exModel = ex ? this.model(ex) : null
          const passes = (exModel?.passes?.[u.modelId] ?? 5) + u.rng.int(-1, 1)
          const k = u.rng.range(0.9, 1.1)
          const settleS = u.rng.range(30, 40)
          // tanpa excavator: waktu muat front (kalibrasi fleet dari Site Editor), +-10%
          const loadS = exModel
            ? settleS + passes * (exModel.cycle_s ?? 28) * k
            : f.def.calibration.load_min * 60 * k
          u.phaseUntil = this.simTime + loadS * 1000
          this.move(u, dt, null, 8)
          return
        }
        u.stopAt = u.path.lengthM - QUEUE_LOAD_FIRST_M - 17 * Math.max(0, k)
        this.move(u, dt, null)
        return
      }
      case 'spot': {
        if (!f) return
        const arrived = this.move(u, dt, null, 8)
        if (arrived) {
          u.phase = 'loading'
          // minimal 1 menit di posisi muat walau manuver lama
          u.phaseUntil = Math.max(u.phaseUntil, this.simTime + 75_000)
        }
        return
      }
      case 'loading': {
        u.v = 0
        if (this.simTime >= u.phaseUntil && f) {
          f.queue = f.queue.filter((x) => x !== u.id)
          f.loading = null
          u.loaded = true
          u.payload = this.nominalPayload(u) * Math.min(1.08, Math.max(0.9, u.rng.normal(1, 0.04)))
          // Next to dump: muatan ini (satu kali) dibuang ke titik buang baru
          if (u.pendingDump) {
            this.setDumpOverride(u, u.pendingDump.node)
            u.pendingDump = null
          }
          u.path = this.legs(u, f).haul
          u.d = 0
          u.stopAt = null
          u.phase = 'haul'
        }
        return
      }
      case 'haul': {
        if (!f || !u.path) return
        const legs = this.legs(u, f)
        // titik buang khusus berlaku tapi path masih ke titik lama (mis. lanjut sesudah standby): belok ke sana
        if (legs.dumpNode !== f.dumpNode && u.path.toNode !== legs.dumpNode && !this.operatorHeld(u)) {
          this.leaveQueues(u)
          this.rerouteTo(u, legs.dumpNode)
          u.stopAt = null
        }
        const dump = this.dumps.get(legs.dumpNode)
        const remain = u.path.lengthM - u.d
        if (dump && remain < DUMP_JOIN_M && !dump.queue.includes(u.id) && !dump.occupants.includes(u.id))
          dump.queue.push(u.id)
        if (dump && (dump.queue.includes(u.id) || dump.occupants.includes(u.id))) {
          const slot = dump.occupants.indexOf(u.id)
          if (slot >= 0) {
            u.stopAt = u.path.lengthM - slot * 15
            if (this.move(u, dt, null, 10) && u.v === 0) {
              u.phase = 'dump'
              u.phaseUntil = this.simTime + (this.model(u).dump_s ?? 60) * u.rng.range(0.9, 1.1) * 1000
            }
          } else {
            const k = dump.queue.indexOf(u.id)
            u.stopAt = u.path.lengthM - QUEUE_DUMP_FIRST_M - 30 * Math.max(0, k)
            u.phase = remain < DUMP_JOIN_M ? 'queue_dump' : 'haul'
            this.move(u, dt, leader)
          }
          return
        }
        this.move(u, dt, leader)
        return
      }
      case 'queue_dump': {
        u.phase = 'haul'
        this.updateTruck(u, dt, leader)
        return
      }
      case 'dump': {
        u.v = 0
        if (this.simTime < u.phaseUntil) return
        const here = f ? this.legs(u, f).dumpNode : null
        const dump = here ? this.dumps.get(here) : null
        if (dump) dump.occupants = dump.occupants.filter((x) => x !== u.id)
        u.loaded = false
        u.payload = 0
        // titik buang khusus (Next to dump / Dumping langsung) cuma untuk satu muatan: berikutnya titik buang fleet
        u.dumpOverride = null
        if (u.pendingFleetId !== undefined) {
          const from = u.fleetId
          u.fleetId = u.pendingFleetId
          u.pendingFleetId = undefined
          u.pendingLoadOrder = null
          if (from && isAlias(from)) this.dropAliasIfUnused(from)
        }
        if (u.fuelLevel < u.tankL * 0.25) {
          const from = here ?? this.anchorNode(u)
          u.path = this.world.routePath(from, 'FS')
          u.d = 0
          u.stopAt = null
          u.phase = 'to_fuel'
          return
        }
        if (!u.fleetId) {
          this.goTo(u, 'PARK', 'standby')
          return
        }
        const nf = this.fleets.get(u.fleetId)
        const nextLegs = nf ? this.legs(u, nf) : null
        if (nextLegs && nextLegs.dumpNode === here) {
          u.path = nextLegs.ret
          u.d = 0
          u.stopAt = null
          u.phase = 'to_loader'
          // waktu hilang realistis (job efficiency ~0,83): kadang nunggu dozer merapikan disposal
          if (u.rng.chance(0.5)) {
            u.stopAt = 55
            u.phaseUntil = this.simTime + u.rng.range(2, 5) * MIN
            ;(u as SimUnit & { waitUntil?: number }).waitUntil = u.phaseUntil
          }
        } else this.routeToLoader(u)
        return
      }
      case 'to_fuel': {
        if (this.move(u, dt, leader)) {
          u.phase = 'refuel'
          u.phaseUntil = this.simTime + u.rng.range(8, 12) * MIN
          this.setOpStatus(u, 'delay', 'D03')
        }
        return
      }
      case 'refuel': {
        u.v = 0
        if (this.simTime >= u.phaseUntil) {
          const liters = Math.round((u.tankL * 0.95 - u.fuelLevel) * u.rng.range(0.98, 1.02))
          u.fuelLevel = u.tankL * 0.95
          const [lon, lat] = this.world.proj.toLonLat(u.pos.x, u.pos.y)
          this.sink.ops({
            type: 'refuel_recorded',
            ts: new Date(this.simTime).toISOString(),
            actor: 'fuelman',
            unitId: u.id,
            liters,
            source: 'FS',
            fuelman: 'Fuelman FS',
            hm: Math.round(u.hm * 10) / 10,
            lon,
            lat,
          })
          this.setOpStatus(u, 'operating', null)
          this.routeToLoader(u)
        }
        return
      }
      case 'travel':
        this.updateTravel(u, dt, leader)
        return
      default:
        if (!['breakdown', 'standby', 'ishoma', 'idle_stop', 'shift_start', 'parked'].includes(u.phase))
          u.phase = 'to_loader'
    }
  }

  private processDumps() {
    for (const d of this.dumps.values()) {
      while (d.occupants.length < d.capacity && d.queue.length > 0) {
        const id = d.queue.shift() as string
        d.occupants.push(id)
      }
    }
  }

  // ---------------------------------------------------- loader & support

  private updateLoader(u: SimUnit) {
    u.v = 0
    if (u.phase !== 'work') return
    const f = this.fleetOfLoader(u.id)
    // fleet nonaktif atau tanpa fleet: operator tiruan berhenti sendiri; operator asli mengikuti arahan di tablet
    if (!f?.active && !this.operatorHeld(u)) {
      this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
      this.setOpStatus(u, 'standby', 'S06')
      u.ignition = false
      return
    }
    if (!f) return
    // ayunan bucket: heading bergoyang saat memuat
    if (f.loading) u.heading = (u.heading + u.rng.range(-6, 6) + 360) % 360
    // rapikan front / reposisi sesekali (2 sampai 4 menit tiap 45 sampai 75 menit), hanya di sela muat
    const x = u as SimUnit & { nextCleanAt?: number; cleanUntil?: number }
    if (x.nextCleanAt === undefined) x.nextCleanAt = this.simTime + u.rng.range(20, 75) * MIN
    if (!f.loading && this.simTime >= x.nextCleanAt) {
      x.cleanUntil = this.simTime + u.rng.range(2, 4) * MIN
      x.nextCleanAt = x.cleanUntil + u.rng.range(45, 75) * MIN
    }
  }

  private updateDozer(u: SimUnit, dt: number) {
    if (!u.path) return
    if (u.phase !== 'work') return
    if (this.move(u, dt, null, u.rng.range(u.patrolKmh[0], u.patrolKmh[1]))) {
      // dorong maju lalu mundur
      const p = u.path
      u.path = straightPath(p.id, p.pts[1] as XY, p.pts[0] as XY, { speedLimitKmh: 6 })
      u.d = 0
    }
  }

  private updatePatrol(u: SimUnit, dt: number, leader: SimUnit | null) {
    if (u.phase === 'travel') return this.updateTravel(u, dt, leader)
    if (u.phase !== 'patrol') return
    if (!u.path) {
      const target = u.waypoints[u.wpIndex % u.waypoints.length] ?? u.homeNode
      const from = this.world.graph.nearestNode(u.pos)?.id ?? u.homeNode
      u.path = from === target ? null : this.world.routePath(from, target)
      u.d = 0
      u.stopAt = null
      if (!u.path) {
        u.wpIndex++
        return
      }
    }
    if (u.phaseUntil > this.simTime) {
      u.v = 0
      return
    }
    u.ignition = true
    if (this.move(u, dt, leader)) {
      u.wpIndex++
      u.path = null
      if (u.cls === 'fuel_truck') this.fieldRefuel(u)
      const stopMin =
        u.cls === 'light_vehicle' || u.cls === 'manhaul'
          ? u.rng.range(5, 10)
          : u.cls === 'fuel_truck'
            ? u.rng.range(10, 15)
            : u.rng.range(0.5, 3)
      u.phaseUntil = this.simTime + stopMin * MIN
      // berhenti lama: mesin dimatikan (bukan idle)
      if (stopMin > 3) u.ignition = false
    }
  }

  /**
   * Fuel truck tiba di front alat muat: isi BBM excavator fleet itu kalau tangkinya di bawah 60% (di dunia nyata
   * dicatat fuelman, jadi lewat `refuel_recorded`). Tanpa RNG supaya gerak unit lain tidak bergeser.
   */
  private fieldRefuel(ft: SimUnit) {
    const node = ft.waypoints[(ft.wpIndex - 1) % ft.waypoints.length]
    const f = [...this.fleets.values()].find((x) => x.active && !isAlias(x.id) && x.loadNode === node)
    const ex = f?.loaderId ? this.units.get(f.loaderId) : undefined
    if (!ex || ex.phase === 'breakdown' || ex.fuelLevel >= ex.tankL * 0.6) return
    this.fillLoader(ex, ft.id, `Fuelman ${ft.id}`)
  }

  private fillLoader(ex: SimUnit, source: string, fuelman: string) {
    const liters = Math.round(ex.tankL * 0.95 - ex.fuelLevel)
    if (liters <= 0) return
    ex.fuelLevel = ex.tankL * 0.95
    const [lon, lat] = this.world.proj.toLonLat(ex.pos.x, ex.pos.y)
    this.sink.ops({
      type: 'refuel_recorded',
      ts: new Date(this.simTime).toISOString(),
      actor: 'fuelman',
      unitId: ex.id,
      liters: Math.min(liters, 5000),
      source,
      fuelman,
      hm: Math.round(ex.hm * 10) / 10,
      lon,
      lat,
    })
  }

  /** Perjalanan ke node tertentu (perintah go_to / ke parkir). */
  goTo(u: SimUnit, nodeId: string, onArrive: 'standby' | 'resume' | 'refuel' | 'repair') {
    const from = this.anchorNode(u)
    const next = from === nodeId ? null : this.world.routePath(from, nodeId)
    this.leaveQueues(u)
    if (!next) {
      this.arrive(u, onArrive)
      return
    }
    u.path = u.path ? this.continuePath(u, next) : next
    u.stopAt = null
    u.phase = 'travel'
    u.ignition = true
    u.waypoints = u.behavior === 'patrol' ? u.waypoints : [nodeId]
    ;(u as SimUnit & { onArrive?: string }).onArrive = onArrive
  }

  /** Ikut rute dari editor: lewat jalan ke awal rute, jalani rute, sampai tujuan lalu standby. */
  followRoute(u: SimUnit, edges: EdgeRef[], fromNode: string, toNode: string) {
    const anchor = this.anchorNode(u)
    const lead = anchor === fromNode ? [] : (this.world.graph.shortestEdges(anchor, fromNode) ?? [])
    const next = this.world.graph.buildPath(
      `${u.id}:route:${this.simTime}`,
      [...lead, ...edges],
      anchor,
      toNode,
    )
    this.leaveQueues(u)
    u.path = u.path ? this.continuePath(u, next) : next
    u.stopAt = null
    u.phase = 'travel'
    u.ignition = true
    u.waypoints = u.behavior === 'patrol' ? u.waypoints : [toNode]
    ;(u as SimUnit & { onArrive?: string }).onArrive = 'standby'
  }

  /** Perjalanan ke titik bebas: lewat jaringan jalan ke node terdekat, lalu lurus ke titik. */
  goToPoint(u: SimUnit, lon: number, lat: number, breakdownId: number | null) {
    const target = this.world.proj.toXY(lon, lat)
    const near = this.world.graph.nearestNode(target)?.id ?? u.homeNode
    const from = this.anchorNode(u)
    const base =
      from === near
        ? straightPath(`${u.id}:pt`, u.pos, this.world.nodePt(near))
        : this.world.routePath(from, near)
    const next = appendPoint(`${u.id}:to:${Math.round(lon * 1e5)}:${Math.round(lat * 1e5)}`, base, target)
    this.leaveQueues(u)
    u.path = u.path && from !== near ? this.continuePath(u, next) : next
    if (!u.path || u.path === next) u.d = 0
    u.stopAt = null
    u.phase = 'travel'
    u.ignition = true
    const x = u as SimUnit & { onArrive?: string; breakdownTarget?: number | null }
    x.onArrive = 'standby'
    x.breakdownTarget = breakdownId
  }

  private updateTravel(u: SimUnit, dt: number, leader: SimUnit | null) {
    if (this.move(u, dt, leader)) {
      const x = u as SimUnit & { onArrive?: string; breakdownTarget?: number | null }
      if (x.breakdownTarget) {
        // mekanik tiba di lokasi: lapor mulai perbaikan (di dunia nyata dari tablet/radio mekanik)
        const target = [...this.units.values()].find(
          (t) => t.phase === 'breakdown' && Math.hypot(t.pos.x - u.pos.x, t.pos.y - u.pos.y) < 80,
        )
        if (target) target.repairSince = this.simTime
        this.sink.ops({
          type: 'breakdown_updated',
          ts: new Date(this.simTime).toISOString(),
          actor: 'sim_mechanic',
          unitId: target?.id ?? u.id,
          breakdownId: x.breakdownTarget,
          status: 'in_repair',
        })
        x.breakdownTarget = null
      }
      this.arrive(u, (x.onArrive ?? 'standby') as 'standby' | 'resume')
    }
  }

  private arrive(u: SimUnit, onArrive: string) {
    u.v = 0
    if (onArrive === 'resume') {
      u.phase = u.behavior === 'truck' ? 'to_loader' : u.behavior === 'patrol' ? 'patrol' : 'work'
      u.path = u.behavior === 'patrol' ? null : u.path
      if (u.behavior === 'truck') this.routeToLoader(u)
      return
    }
    u.phase = u.behavior === 'parked' || u.cls === 'light_vehicle' ? 'parked' : 'standby'
    u.phaseUntil = Number.POSITIVE_INFINITY
    // truk kosong yang tiba: Lanjut kerja / Mulai kerja berangkat ke alat muat, bukan fase lama sebelum perintah
    if (onArrive === 'standby' && u.behavior === 'truck' && !u.loaded) u.resume = null
    if (u.phase === 'parked') u.ignition = u.cls === 'light_vehicle'
    if (onArrive === 'standby' && isHauler(u.cls)) this.setOpStatus(u, 'standby', u.parkReason ?? 'S06')
    // Standby di parkir dengan batas waktu (serah terima shift): lanjut kerja sendiri sesudahnya
    if (u.parkReason && u.parkHoldMs !== undefined && u.phase === 'standby')
      u.phaseUntil = this.simTime + u.parkHoldMs
  }

  // ------------------------------------------------------------------ BBM

  private loadFactor(u: SimUnit): number {
    if (!u.ignition) return -1
    const grade = u.path ? pointAt(u.path, u.d).seg.gradePct : 0
    switch (u.phase) {
      case 'loading':
        return 0.4
      case 'dump':
        return 0.9
      case 'work':
        if (u.behavior === 'loader') {
          const f = this.fleetOfLoader(u.id)
          return f?.loading ? 1.3 : 0.4
        }
        return 0.85
      default:
        break
    }
    if (u.v < 0.3) return 0
    if (grade < -2) return 0.45
    if (u.loaded) return grade > 2 ? 1.7 : 1.3
    return grade > 2 ? 1.15 : 0.85
  }

  /** rate = idle + (kerja - idle) x load_factor x N(1; 0,03). Flow meter masuk & balik. */
  private updateFuel(u: SimUnit, dt: number) {
    const spec = this.model(u).fuel
    const lf = this.loadFactor(u)
    if (!spec || lf < 0) {
      ;(u as SimUnit & { rate?: number }).rate = 0
      return
    }
    const rate = Math.max(
      0,
      (spec.idle_lph + (spec.working_lph - spec.idle_lph) * lf) * u.rng.normal(1, 0.03),
    )
    const burned = (rate * dt) / 3600
    u.totalizer += burned
    u.fuelLevel = Math.max(0, u.fuelLevel - burned)
    ;(u as SimUnit & { rate?: number }).rate = rate
    // Site tanpa fuel truck terpantau (wbn cuma ADT + EXC): fuelman FS isi excavator di front, dicatat sumber FS.
    this.hasFuelTruck ??= [...this.units.values()].some((x) => x.cls === 'fuel_truck')
    if (
      !this.hasFuelTruck &&
      u.behavior === 'loader' &&
      u.phase !== 'breakdown' &&
      u.fuelLevel < u.tankL * 0.25
    )
      this.fillLoader(u, 'FS', 'Fuelman FS')
  }
  private hasFuelTruck?: boolean

  // -------------------------------------------------------------- telemetri

  private maybeEmit(u: SimUnit) {
    const interval =
      (this.simTime < this.coarseEmitUntil ? WARMUP_EMIT_INTERVAL_S : this.opts.emitIntervalS) * 1000
    if (
      Math.floor((this.simTime - u.emitOffset) / interval) ===
      Math.floor((u.lastEmit - u.emitOffset) / interval)
    )
      return
    u.lastEmit = this.simTime
    const msg = this.buildTelemetry(u)
    if (this.simTime < u.offlineUntil) {
      u.buffer.push(msg)
      return
    }
    if (u.buffer.length > 0) {
      for (const m of u.buffer) this.sink.telemetry(m)
      u.buffer = []
    }
    this.sink.telemetry(msg)
  }

  private buildTelemetry(u: SimUnit): TelemetryV1 {
    const m = this.model(u)
    const moving = u.v > 0.3
    const noiseM = moving ? 2.5 : 1
    const x = u.pos.x + u.rng.normal(0, noiseM / 2)
    const y = u.pos.y + u.rng.normal(0, noiseM / 2)
    const [lon, lat] = this.world.proj.toLonLat(x, y)
    const rate = (u as SimUnit & { rate?: number }).rate ?? 0
    const ret = m.fuel?.return_ratio ?? 0.5
    const fuelIn = rate > 0 ? (rate / (1 - ret)) * u.rng.normal(1, 0.01) : 0
    const fuelOut = rate > 0 ? Math.max(0, fuelIn - rate) * u.rng.normal(1, 0.01) : 0
    const speedKmh = moving ? Math.max(0, u.v * 3.6 + u.rng.normal(0, 0.75)) : 0
    const inPit = lat < -0.6 && isHauler(u.cls) && u.rng.chance(0.02)
    const msg: TelemetryV1 = {
      v: 1,
      source: 'sim',
      deviceId: u.deviceId,
      unitId: u.id,
      ts: new Date(this.simTime).toISOString(),
      lat: Math.round(lat * 1e7) / 1e7,
      lon: Math.round(lon * 1e7) / 1e7,
      speedKmh: Math.round(speedKmh * 10) / 10,
      headingDeg: Math.round(u.heading) % 360,
      gpsFix: inPit ? 'weak' : 'ok',
      ignition: u.ignition,
      hm: Math.round(u.hm * 10) / 10,
    }
    if (m.fuel) {
      msg.fuelInLph = Math.round(fuelIn * 10) / 10
      msg.fuelOutLph = Math.round(fuelOut * 10) / 10
      msg.fuelTotalL = Math.round(u.totalizer * 10) / 10
      // sensor level tangki ikut paket flow meter (unit tanpa `tank_l` di master tidak dipasang sensor)
      if (m.tank_l) msg.fuelLevelL = fuelSenderReading(u.fuelLevel, m.tank_l, moving, this.senderRng)
    }
    if (isHauler(u.cls)) {
      if (m.payload_source === 'plm') msg.payload = u.loaded ? Math.round(u.payload * 10) / 10 : 0
      // model nominal (WBN) tidak punya sensor muatan: worker pakai payload nominal x ritase
      else if (m.payload_source !== 'nominal' && u.phase === 'dump' && u.loaded)
        msg.payload = Math.round(u.payload * 10) / 10
    }
    if (u.dms) {
      msg.dms = u.dms
      u.dms = undefined
    }
    return msg
  }

  // -------------------------------------------------------------- perintah

  command(c: SimCommand) {
    const unit = 'unitId' in c ? this.units.get(c.unitId) : undefined
    switch (c.cmd) {
      case 'set_speed':
        this.speed = c.speed
        return
      case 'pause':
        this.paused = true
        return
      case 'resume':
        this.paused = false
        return
      case 'weather':
        this.applyWeather(c.condition)
        return
      case 'assign_fleet': {
        if (!unit || !isHauler(unit.cls)) return
        if (c.fleetId) {
          const f = this.fleets.get(c.fleetId)
          if (f && !f.active) {
            f.active = true
            const ex = f.loaderId ? this.units.get(f.loaderId) : undefined
            if (ex && ex.phase === 'standby' && !this.operatorHeld(ex)) {
              ex.ignition = true
              this.setOpStatus(ex, 'operating', null)
              ex.phase = 'work'
            }
          }
        }
        unit.behavior = 'truck'
        if (unit.loaded) {
          unit.pendingFleetId = c.fleetId
          unit.pendingLoadOrder = null
          return
        }
        if (unit.phase === 'breakdown') {
          // truk rusak (Cari pengganti): cuma pembukuan, tidak bergerak dan status tidak berubah
          this.leaveQueues(unit)
          unit.fleetId = c.fleetId
          unit.pendingFleetId = undefined
          unit.dumpOverride = null
          if (unit.resume === 'loading' || unit.resume === 'spot' || unit.resume === 'queue_load')
            unit.resume = 'to_loader'
          return
        }
        this.leaveQueues(unit)
        unit.fleetId = c.fleetId
        unit.pendingFleetId = undefined
        // assignment baru: titik buang fleet lagi
        unit.dumpOverride = null
        if (!c.fleetId) {
          this.goTo(unit, 'PARK', 'standby')
          return
        }
        if (unit.status !== 'operating') this.setOpStatus(unit, 'operating', null)
        unit.ignition = true
        this.routeToLoader(unit)
        return
      }
      case 'go_to':
        // unit rusak tidak bisa jalan: cuma `repair` yang mengakhiri breakdown
        if (!unit || unit.phase === 'breakdown') return
        if (c.lon !== undefined && c.lat !== undefined)
          this.goToPoint(unit, c.lon, c.lat, c.breakdownId ?? null)
        else if (c.nodeId)
          this.goTo(
            unit,
            c.nodeId,
            c.onArrive === 'refuel' || c.onArrive === 'repair' ? 'standby' : c.onArrive,
          )
        return
      case 'set_status': {
        if (!unit || unit.phase === 'breakdown') return
        unit.status = c.status
        unit.reason = c.reasonCode
        if (c.status === 'standby' || c.status === 'maintenance')
          this.interrupt(unit, 'standby', Number.POSITIVE_INFINITY)
        else if (c.status === 'operating' && ['standby', 'idle_stop', 'shift_start'].includes(unit.phase))
          this.resumeWork(unit)
        return
      }
      case 'breakdown':
        if (unit && unit.phase !== 'breakdown') {
          this.leaveQueues(unit)
          this.interrupt(unit, 'breakdown', Number.POSITIVE_INFINITY)
          unit.ignition = false
          unit.status = 'breakdown'
          unit.repairSince = 0
        }
        return
      case 'repair':
        if (unit) this.repair(unit)
        return
      case 'reset':
        this.reset()
        return
      case 'tablet':
        this.setTablet(c.unitId, c.attached, c.hold)
        return
      case 'run_scenario':
        this.runScenario(c.scenarioId)
        return
      case 'fleet_active': {
        const f = this.fleets.get(c.fleetId)
        if (!f) return
        f.active = c.active
        const ex = f.loaderId ? this.units.get(f.loaderId) : undefined
        if (!ex) return
        // alat muat bertablet menunggu Mulai kerja dari operatornya
        if (c.active && ex.phase === 'standby' && !this.operatorHeld(ex)) {
          ex.ignition = true
          this.setOpStatus(ex, 'operating', null)
          ex.phase = 'work'
        }
        // nonaktif: updateLoader membuat excavator standby S06 di tick berikutnya
        return
      }
      case 'cancel_order':
        // dispatcher membatalkan: kartu yang belum diterima dibuang, Next to dump/load yang menunggu dilupakan
        this.pendingOrders = this.pendingOrders.filter((p) => p.cmd.orderId !== c.orderId)
        if (unit) this.dropDeferred(unit, c.orderId)
        return
      case 'order': {
        if (!unit) return
        // perintah terbaru yang berlaku: Next to dump/load sebelumnya batal (web sudah membatalkannya di DB)
        this.dropDeferred(unit, null, c.orderId)
        if (c.execute) this.executeOrder(unit, c)
        else if (!unit.tablet && !unit.held) {
          // operator tiruan membaca kartu perintah lalu menekan "Terima"
          this.pendingOrders.push({ at: this.simTime + unit.rng.range(4, 10) * 1000, cmd: c })
        }
        return
      }
      case 'offline':
        this.goOffline(c.unitId, c.seconds)
        return
      default:
        return
    }
  }

  /** Jadwal aksi skenario (waktu simulasi). */
  private scenarioSteps: { at: number; run: () => void }[] = []

  private runSteps(t: number) {
    const due = this.scenarioSteps.filter((x) => x.at <= t)
    if (due.length === 0) return
    this.scenarioSteps = this.scenarioSteps.filter((x) => x.at > t)
    for (const x of due) x.run()
  }

  /**
   * Skenario demo yang berupa kejadian fisik di unit (docs/07-simulator.md bagian 10).
   * Simulator hanya membuat kejadiannya; deteksi & alert tetap oleh worker dari data mentah.
   */
  runScenario(id: string) {
    const t = this.simTime
    switch (id) {
      case 'SCN-01': {
        // DT-204 ditaruh 200 m sebelum HR-01 KM 5,0 di rute angkut, jalan sampai KM 5,0, berhenti, lapor ban pecah
        const u = this.units.get('DT-204')
        const f = this.fleets.get('F2')
        if (!u || !f) return
        this.leaveQueues(u)
        const p = f.haul
        const target = this.world.proj.toXY(...(this.kmPoint(5.0) as [number, number]))
        let best = { d: 0, dist: Number.POSITIVE_INFINITY }
        for (let d = 0; d <= p.lengthM; d += 5) {
          const q = pointAt(p, d)
          const dd = Math.hypot(q.x - target.x, q.y - target.y)
          if (dd < best.dist) best = { d, dist: dd }
        }
        if (u.phase === 'breakdown') this.repair(u)
        u.fleetId = 'F2'
        u.behavior = 'truck'
        u.path = p
        u.d = Math.max(0, best.d - 200)
        u.v = 7
        u.loaded = true
        u.payload = this.nominalPayload(u)
        u.stopAt = best.d
        u.phase = 'haul'
        u.ignition = true
        this.setOpStatus(u, 'operating', null)
        this.syncPos(u)
        // sampai di KM 5,0 (sekitar 35 detik) lalu operator tiruan melapor dari tablet
        this.scenarioSteps.push({
          at: t + 40_000,
          run: () => {
            u.stopAt = null
            if (u.tablet) {
              // tablet asli dipegang orang: unit berhenti, laporan ditekan manual di tablet
              this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
              return
            }
            u.autoRepairAt = 0
            this.reportBreakdown(u, 'B01')
          },
        })
        return
      }
      case 'SCN-02': {
        // DT-103 kosong di E08 arah Simpang Tengah, 52 km/jam selama 9 detik di batas 40
        const u = this.units.get('DT-103')
        if (!u) return
        this.leaveQueues(u)
        const g = this.world.graph
        const p = g.buildPath('SCN-02:E08', g.shortestEdges('DT_IN', 'J3') ?? [], 'DT_IN', 'J3')
        u.path = p
        u.d = Math.min(120, p.lengthM / 4)
        u.v = 11
        u.loaded = false
        u.payload = 0
        u.stopAt = null
        u.phase = 'travel'
        u.ignition = true
        ;(u as SimUnit & { onArrive?: string }).onArrive = 'resume'
        const x = u as SimUnit & { forceKmh?: number; forceUntil?: number }
        x.forceKmh = 54
        x.forceUntil = t + 22_000 // ~10 detik akselerasi + 9 detik di atas 43 km/jam
        this.syncPos(u)
        return
      }
      case 'SCN-03': {
        // DT-106: catat isi ulang sebagai baseline, flow meter mencatat 520 L terbakar, lalu isi 640 L
        const u = this.units.get('DT-106')
        if (!u) return
        const [lon, lat] = this.world.proj.toLonLat(u.pos.x, u.pos.y)
        const ts = new Date(t).toISOString()
        const fill = Math.max(50, Math.round(u.tankL * 0.95 - u.fuelLevel))
        this.sink.ops({
          type: 'refuel_recorded',
          ts,
          actor: 'fuelman',
          unitId: u.id,
          liters: fill,
          source: 'FS',
          fuelman: 'Fuelman FS',
          hm: Math.round(u.hm * 10) / 10,
          lon,
          lat,
        })
        u.fuelLevel = u.tankL * 0.95
        this.scenarioSteps.push({
          at: t + 4_000,
          run: () => {
            u.totalizer += 520
            u.fuelLevel = Math.max(0, u.fuelLevel - 520)
          },
        })
        this.scenarioSteps.push({
          at: t + 12_000,
          run: () => {
            const [lo, la] = this.world.proj.toLonLat(u.pos.x, u.pos.y)
            this.sink.ops({
              type: 'refuel_recorded',
              ts: new Date(this.simTime).toISOString(),
              actor: 'fuelman',
              unitId: u.id,
              liters: 640,
              source: 'FS',
              fuelman: 'Fuelman FS',
              hm: Math.round(u.hm * 10) / 10,
              lon: lo,
              lat: la,
            })
            u.fuelLevel = Math.min(u.tankL, u.fuelLevel + 640)
          },
        })
        return
      }
      case 'SCN-07': {
        // LV-01 masuk lereng rawan longsor, berhenti 30 detik, keluar
        const u = this.units.get('LV-01')
        const g = this.world.geofences.get('GF-RZ-WALL')
        if (!u || !g) return
        const ring = g.polys[0]?.[0] ?? []
        const c = ring.reduce((a, p) => ({ x: a.x + p.x / ring.length, y: a.y + p.y / ring.length }), {
          x: 0,
          y: 0,
        })
        // supaya cepat terlihat saat demo: ambil titik tepi lereng terdekat ke simpul jalan, LV-01 ditaruh
        // 120 m di luar tepi (arah jalan) lalu jalan lurus masuk 40 m ke dalam zona
        let best: { node: { x: number; y: number }; v: { x: number; y: number }; dist: number } | null = null
        for (const v of ring) {
          const n = this.world.graph.nearestNode(v)
          if (!n) continue
          const np = this.world.nodePt(n.id)
          const dist = Math.hypot(np.x - v.x, np.y - v.y)
          if (!best || dist < best.dist) best = { node: np, v, dist }
        }
        if (!best) return
        const k = 40 / Math.max(40, Math.hypot(c.x - best.v.x, c.y - best.v.y))
        const target = { x: best.v.x + (c.x - best.v.x) * k, y: best.v.y + (c.y - best.v.y) * k }
        // simpul terlalu dekat tepi: mundur lurus keluar dari pusat zona supaya tetap ada jarak jalan masuk
        const out = Math.hypot(best.v.x - c.x, best.v.y - c.y) || 1
        const start =
          best.dist >= 120
            ? best.node
            : { x: best.v.x + ((best.v.x - c.x) / out) * 200, y: best.v.y + ((best.v.y - c.y) / out) * 200 }
        this.leaveQueues(u)
        u.path = straightPath(`${u.id}:scn07`, start, target)
        u.d = Math.max(0, u.path.lengthM - 160)
        u.v = 8
        u.stopAt = null
        u.phase = 'travel'
        u.ignition = true
        ;(u as SimUnit & { onArrive?: string; breakdownTarget?: number | null }).onArrive = 'standby'
        this.syncPos(u)
        // lama perjalanan tergantung posisi LV-01: cek tiap 10 detik, setelah sampai diam 30 detik lalu keluar
        const leave = () => {
          u.phase = 'patrol'
          u.path = null
          u.phaseUntil = 0
        }
        const check = () => {
          if (u.phase === 'travel' && this.simTime < t + 15 * MIN) {
            this.scenarioSteps.push({ at: this.simTime + 10_000, run: check })
          } else {
            this.scenarioSteps.push({ at: this.simTime + 30_000, run: leave })
          }
        }
        this.scenarioSteps.push({ at: t + 10_000, run: check })
        return
      }
      case 'SCN-10': {
        // dashcam DT-205 mendeteksi operator mengantuk: sampel telemetri berikutnya membawa event `drowsy`
        const u = this.units.get('DT-205')
        if (u) u.dms = 'drowsy'
        return
      }
      default:
        return
    }
  }

  /** Titik di HR-01 pada KM tertentu (KM 0 di ROM). */
  private kmPoint(km: number): [number, number] {
    // rantai ruas HR-01 dari titik nol lewat simpul (ruas bisa dipecah di Site Editor)
    const g = this.world.graph
    const [chain] = chainRoad([...g.edges.values()].filter((e) => e.road === 'HR-01'))
    const hr = (chain?.items ?? []).map((it) => ({
      edge: it.id,
      dir: it.reversed ? ('reverse' as const) : ('forward' as const),
    }))
    const p = g.buildPath('HR-01', hr, chain?.startNode ?? 'ROM', 'DB_IN')
    const q = pointAt(p, km * 1000)
    return this.world.proj.toLonLat(q.x, q.y)
  }

  private processOrders(t: number) {
    const due = this.pendingOrders.filter((p) => p.at <= t)
    if (due.length === 0) return
    this.pendingOrders = this.pendingOrders.filter((p) => p.at > t)
    for (const { cmd } of due) {
      const u = this.units.get(cmd.unitId)
      if (!u || u.held) continue
      this.sink.ops({
        type: 'order_acked',
        ts: new Date(t).toISOString(),
        actor: 'sim_operator',
        unitId: u.id,
        orderId: cmd.orderId,
      })
      this.executeOrder(u, cmd)
    }
  }

  /**
   * Lupakan Next to dump/load yang belum berlaku: `orderId` tertentu (Batalkan), atau semua kecuali `keep`
   * (perintah baru datang). Truk yang masih di alias jalur lama tetap kembali ke fleet aslinya.
   */
  private dropDeferred(u: SimUnit, orderId: number | null, keep: number | null = null) {
    const match = (id: number | null | undefined) =>
      id != null && id !== keep && (orderId === null || id === orderId)
    if (match(u.pendingDump?.orderId)) u.pendingDump = null
    if (match(u.pendingLoadOrder)) {
      u.pendingFleetId = u.fleetId && isAlias(u.fleetId) ? baseFleetId(u.fleetId) : undefined
      u.pendingLoadOrder = null
    }
  }

  /** Jalankan perintah yang sudah diterima operator. */
  private executeOrder(u: SimUnit, c: Extract<SimCommand, { cmd: 'order' }>) {
    // perintah lama yang diterima saat unit rusak tidak boleh menggerakkan unit (assign_fleet cuma pembukuan)
    if (u.phase === 'breakdown' && c.kind !== 'assign_fleet' && c.kind !== 'load_now') return
    switch (c.kind) {
      case 'assign_fleet':
      case 'load_now':
        // Loading langsung = pindah fleet sekarang (web menolak truk bermuatan)
        this.command({ cmd: 'assign_fleet', unitId: u.id, fleetId: c.fleetId ?? null })
        return
      case 'next_dump':
        // operator membuang muatan berikutnya ke titik baru: berlaku begitu muat berikutnya selesai
        if (c.dumpNode) u.pendingDump = { orderId: c.orderId, node: c.dumpNode }
        return
      case 'next_load':
        // pindah excavator sesudah buang berikutnya (jalur `pendingFleetId` yang sama dengan pindah fleet bermuatan)
        if (!c.fleetId) return
        u.behavior = 'truck'
        u.pendingFleetId = c.fleetId
        u.pendingLoadOrder = c.orderId
        return
      case 'dump_now': {
        // sedang buang (juga yang diselingi Standby): selesai di tempat dan slotnya lepas di sana. Worker menutup
        // perintahnya: batal, atau selesai kalau tujuannya memang area ini
        if (!c.dumpNode || !u.loaded || this.doing(u) === 'dump') return
        this.setDumpOverride(u, c.dumpNode)
        u.pendingDump = null
        // sedang angkut: keluar antrian buang lama, belok ke titik buang baru dari posisi sekarang
        if (u.phase === 'haul' || u.phase === 'queue_dump') {
          this.leaveQueues(u)
          this.rerouteTo(u, c.dumpNode)
          u.stopAt = null
          u.phase = 'haul'
        }
        return
      }
      case 'go_to':
        // perjalanan ke tujuan dihitung Operasi (worker mencatat Standby S06 saat tiba)
        if (u.status !== 'operating') this.setOpStatus(u, 'operating', null)
        if (c.lon !== undefined && c.lat !== undefined) this.goToPoint(u, c.lon, c.lat, null)
        else if (c.nodeId) this.goTo(u, c.nodeId, 'standby')
        return
      case 'go_to_workshop':
        this.goTo(u, 'WS', 'standby')
        if (isHauler(u.cls)) this.setOpStatus(u, 'maintenance', 'M01')
        return
      case 'refuel':
        if (u.behavior === 'truck' && !u.loaded) {
          this.leaveQueues(u)
          const next = this.world.routePath(this.anchorNode(u), 'FS')
          u.path = this.continuePath(u, next)
          u.stopAt = null
          u.phase = 'to_fuel'
        }
        return
      case 'standby':
        this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
        this.setOpStatus(u, 'standby', c.reasonCode ?? 'S06')
        return
      case 'follow_route':
        if (c.edges?.length && c.fromNode && c.nodeId) {
          if (u.phase === 'standby') this.setOpStatus(u, 'operating', null)
          this.followRoute(u, c.edges, c.fromNode, c.nodeId)
          return
        }
        if (
          ['standby', 'idle_stop', 'shift_start'].includes(u.phase) ||
          (u.phase === 'parked' && u.behavior === 'truck')
        ) {
          this.setOpStatus(u, 'operating', null)
          this.resumeWork(u)
        }
        return
      case 'resume':
        if (
          ['standby', 'idle_stop', 'shift_start'].includes(u.phase) ||
          (u.phase === 'parked' && u.behavior === 'truck')
        ) {
          this.setOpStatus(u, 'operating', null)
          this.resumeWork(u)
        }
        return
    }
  }

  /** Kembali ke kondisi awal: assignment awal, F5 nonaktif, breakdown & standby skenario diakhiri. */
  reset() {
    // DB membatalkan semua perintah terbuka saat Reset demo: jangan "Terima" yang masih menunggu
    this.pendingOrders = []
    this.applyWeather('cerah')
    this.slipperyUntil = 0
    for (const f of this.fleets.values()) f.active = f.def.active
    for (const u of this.units.values()) {
      const m = this.world.units.find((x) => x.id === u.id)
      if (!m) continue
      u.offlineUntil = 0
      // Assign dilupakan: titik buang fleet lagi (DB juga dikembalikan Reset demo). Truk yang sedang buang di titik
      // khusus menyelesaikannya dulu (`dump` yang menghapusnya)
      if (this.doing(u) !== 'dump') u.dumpOverride = null
      u.pendingDump = null
      u.pendingLoadOrder = null
      if (u.held) {
        // operator roster shift ini kembali memegang unit (selama ditahan operatorId tidak diganti)
        u.operatorId = m.operators[this.crew(this.simTime)] ?? null
      }
      u.held = false
      if (this.sessionUnits.has(u.id) && !u.tablet && !u.simSession && u.simLoginAt === null) {
        u.simLoginAt = this.simTime
      }
      if (u.phase === 'breakdown') this.repair(u)
      if (isHauler(u.cls)) {
        const target = this.assignedFleet(m)
        if (u.fleetId !== target || u.pendingFleetId !== undefined) {
          u.pendingFleetId = undefined
          if (u.tablet && TABLET_IDLE.includes(u.phase)) {
            // truk bertablet yang diam: fleet diganti tanpa berangkat, jalan setelah Mulai kerja
            u.fleetId = target
          } else this.command({ cmd: 'assign_fleet', unitId: u.id, fleetId: target })
        }
        // perintah jalan yang sudah diterima (ke titik, bengkel, ikut rute) dan Dumping langsung juga dibatalkan DB:
        // kembali ke siklus fleet, juga kalau sedang diselingi Standby
        const f = u.fleetId ? this.fleets.get(u.fleetId) : undefined
        const doing = this.doing(u)
        const travel = doing === 'travel'
        const paused = doing !== u.phase
        const astray =
          travel || ((doing === 'haul' || doing === 'queue_dump') && u.path?.toNode !== f?.dumpNode)
        // operator asli yang jalan tanpa status Operasi (mis. ke bengkel) menyelesaikan perjalanannya
        if (f && astray && (!travel || paused || !u.tablet || u.status === 'operating')) {
          u.parkReason = null
          u.parkHoldMs = undefined
          this.leaveQueues(u)
          this.rerouteTo(u, u.loaded ? f.dumpNode : f.loadNode)
          u.stopAt = null
          const next = u.loaded ? 'haul' : 'to_loader'
          if (paused) u.resume = next
          else u.phase = next
          if (travel && !paused) this.setOpStatus(u, 'operating', null)
          else if (travel && u.phase === 'standby' && !u.tablet) {
            this.setOpStatus(u, 'operating', null)
            this.resumeWork(u)
          }
        }
      }
      // operator asli yang memutuskan kapan unit jalan lagi
      if (u.tablet) continue
      if (u.behavior === 'loader') {
        const f = this.fleetOfLoader(u.id)
        if (f?.active && u.phase === 'standby') {
          this.setOpStatus(u, 'operating', null)
          u.phase = 'work'
          u.ignition = true
        }
      }
      if (u.phase === 'standby' && u.reason !== 'S06') {
        this.setOpStatus(u, 'operating', null)
        this.resumeWork(u)
      }
    }
  }

  /** Sinyal unit hilang N detik (data ditahan lalu dikirim belakangan). */
  goOffline(unitId: string, seconds: number) {
    const u = this.units.get(unitId)
    if (u) u.offlineUntil = this.simTime + seconds * 1000
  }

  /**
   * Tablet terpasang/dilepas. `hold` (hanya saat dilepas): shift operator selesai atau sesi habis,
   * unit diparkir standby S07 dan tidak diambil operator tiruan sampai tablet login lagi atau reset.
   * Status S07 tidak dikirim sebagai `status_set`: web/worker yang mencatatnya.
   */
  setTablet(unitId: string, attached: boolean, hold = false) {
    const u = this.units.get(unitId)
    if (!u) return
    u.tablet = attached
    if (attached || hold) {
      // login tablet asli menutup sesi simulasi unit ini (replaced) di web; unit ditahan tanpa operator
      u.simSession = null
      u.simLoginAt = null
    }
    if (attached) {
      u.held = false
      return
    }
    if (!hold) {
      // tablet lepas tanpa tahan: operator roster langsung login lagi
      if (this.sessionUnits.has(u.id) && !u.simSession) u.simLoginAt = this.simTime
      return
    }
    u.held = true
    this.pendingOrders = this.pendingOrders.filter((p) => p.cmd.unitId !== u.id)
    // sudah breakdown atau parkir di tempat: cukup ditahan, status dan fasenya tidak diubah
    if (u.phase === 'breakdown' || u.phase === 'parked') return
    this.leaveQueues(u)
    u.v = 0
    this.interrupt(u, 'standby', Number.POSITIVE_INFINITY)
    u.status = 'standby'
    u.reason = 'S07'
  }

  // ------------------------------------------------------------- snapshot

  snapshot(): string {
    const units = [...this.units.values()].map((u) => ({ ...u, rng: u.rng.state }))
    const fleets = [...this.fleets.values()]
      .filter((f) => !isAlias(f.id))
      .map((f) => ({
        id: f.id,
        active: f.active,
        queue: f.queue,
        loading: f.loading,
      }))
    const dumps = [...this.dumps.values()]
    return JSON.stringify({
      v: 1,
      simTime: this.simTime,
      speed: this.speed,
      weather: this.weather,
      slipperyUntil: this.slipperyUntil,
      lastRandomBreakdown: Number.isFinite(this.lastRandomBreakdown) ? this.lastRandomBreakdown : null,
      shiftKey: this.currentShiftKey,
      schedule: scheduleToWire(this.schedule),
      units,
      fleets,
      dumps,
    })
  }

  restore(json: string) {
    const s = JSON.parse(json, (_k, v) => (v === null ? null : v))
    if (s.v !== 1) throw new Error('Versi snapshot tidak cocok')
    this.simTime = s.simTime
    this.speed = s.speed
    this.weather = s.weather
    this.slipperyUntil = s.slipperyUntil ?? 0
    this.lastRandomBreakdown = s.lastRandomBreakdown ?? Number.NEGATIVE_INFINITY
    this.currentShiftKey = s.shiftKey
    // snapshot lama tanpa jadwal: jadwal engine tetap
    const sched = shiftScheduleWireSchema.safeParse(s.schedule)
    if (sched.success) this.setSchedule(scheduleFromWire(sched.data))
    const fixPath = (p: Path | null) =>
      p ? { ...p, cornerKmh: p.cornerKmh.map((x) => (x === null ? Number.POSITIVE_INFINITY : x)) } : null
    for (const raw of s.units as (SimUnit & { rng: number })[]) {
      const u = this.units.get(raw.id)
      if (!u) continue
      Object.assign(u, raw, {
        rng: new Rng(raw.rng),
        path: fixPath(raw.path),
        phaseUntil: raw.phaseUntil ?? Number.POSITIVE_INFINITY,
        moodUntil: raw.moodUntil ?? 0,
        held: raw.held ?? false,
        repairSince: raw.repairSince ?? 0,
        simSession: raw.simSession ?? null,
        simLoginAt: raw.simLoginAt ?? null,
      })
      // alias jalur lama tidak ikut snapshot: truk langsung memakai fleet aslinya
      if (u.fleetId && isAlias(u.fleetId)) {
        u.fleetId = u.pendingFleetId ?? baseFleetId(u.fleetId)
        u.pendingFleetId = undefined
      }
      // snapshot lama tanpa sesi simulasi: operator roster login seperti engine baru (jeda shift, atau langsung)
      if (raw.simSession === undefined && raw.simLoginAt === undefined && this.sessionUnits.has(u.id)) {
        const shiftStart = shiftAtIn(this.schedule, new Date(this.simTime)).start.getTime()
        u.simLoginAt =
          u.tablet || u.held
            ? null
            : Math.max(this.simTime, shiftStart + this.loginDelay(u.id, this.currentShiftKey))
      }
    }
    for (const f of s.fleets as { id: string; active: boolean; queue: string[]; loading: string | null }[]) {
      // status aktif tidak ditimpa: data fleet (database) yang benar
      const rt = this.fleets.get(f.id)
      if (rt) Object.assign(rt, { queue: f.queue, loading: f.loading })
    }
    for (const d of s.dumps as DumpRt[]) this.dumps.set(d.node, d)
  }
}

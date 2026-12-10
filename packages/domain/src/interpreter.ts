/**
 * Interpretasi telemetri mentah jadi data turunan: zona, aktivitas, ritase, overspeed, idle, BBM.
 * Murni (tanpa IO). Dipakai worker (live) dan `sim:check` (kalibrasi), jadi aturannya satu.
 * Aturan: docs/03-domain-mining.md bagian 4, 6, 7.
 */
import {
  isHauler,
  isLoader,
  type TelemetryV1,
  type UnitActivity,
  type UnitClass,
  type UnitStatus,
} from '@fms/shared'
import {
  type CycleClose,
  type CycleRecord,
  type CycleRules,
  CycleTracker,
  DEFAULT_CYCLE_RULES,
  IdleDetector,
  type IdleRules,
  type IdleSignal,
  type LeftLoaded,
  OverspeedDetector,
  type OverspeedEvent,
} from './detectors'
import {
  type BBox,
  bboxOf,
  dist,
  distToSegment,
  inBBox,
  type LocalProjection,
  headingDeg as pieceHeading,
  type XY,
} from './geo'
import type { Geofence, GeofenceIndex } from './geofence-index'
import { DEFAULT_OVERSPEED_RULES, type OverspeedRules } from './overspeed'
import { type SpeedSign, signLimit, signsBySegment } from './road-signs'

export type RoadSegmentGeo = {
  id: string
  road: string
  speedLimitKmh: number
  widthM: number
  pts: XY[]
  bbox: BBox
}

export function prepareRoads(
  proj: LocalProjection,
  segments: {
    id: string
    road: string
    speedLimitKmh: number
    widthM: number | null
    coordinates: number[][]
  }[],
): RoadSegmentGeo[] {
  return segments.map((s) => {
    const pts = s.coordinates.map(([lon, lat]) => proj.toXY(lon ?? 0, lat ?? 0))
    return {
      id: s.id,
      road: s.road,
      speedLimitKmh: s.speedLimitKmh,
      widthM: s.widthM ?? 20,
      pts,
      bbox: bboxOf(pts),
    }
  })
}

export type UnitMeta = {
  id: string
  cls: UnitClass
  /** fleet sekarang (truk) */
  fleetId: string | null
  /** status yang diset operator/dispatcher; idle hanya dihitung saat unit seharusnya bekerja */
  opStatus?: UnitStatus
  /**
   * Area kerja target fleet truk (dari Setting fleet). Kotak destination / area kerja berpasangan fleet lain
   * cuma dihitung kalau truk berhenti di dalamnya. Tidak diisi = semua dianggap target.
   */
  targets?: { loadGeofenceId: string | null; dumpGeofenceId: string | null }
}

export type InterpreterRules = {
  overspeed: OverspeedRules
  idle: IdleRules & { excluded_geofence_types: string[] }
  queue: { radius_m: number; max_speed_kmh: number }
  ritase: CycleRules
}

export const DEFAULT_INTERPRETER_RULES: InterpreterRules = {
  overspeed: DEFAULT_OVERSPEED_RULES,
  idle: {
    min_minutes: 5,
    max_speed_kmh: 1,
    excluded_geofence_types: ['loading', 'dumping', 'destination', 'facility'],
  },
  queue: { radius_m: 160, max_speed_kmh: 3 },
  ritase: DEFAULT_CYCLE_RULES,
}

/** Jarak maksimal truk ke excavator supaya dianggap "sedang dimuat". */
const AT_LOADER_M = 32
/** Jarak maksimal truk ke titik buang supaya dianggap "sedang buang". */
const AT_DUMP_M = 32
/** Jeda data lebih dari ini tidak dihitung ke jam mesin/BBM (device offline). */
const MAX_GAP_S = 30

export type FuelDelta = {
  hourStart: number
  inL: number
  outL: number
  usedL: number
  engineS: number
  idleS: number
  idleFuelL: number
  workingS: number
  distanceM: number
}

export type ZoneExit = { geofence: Geofence; enteredAt: number; exitedAt: number; maxSpeedKmh: number }

export type Interpretation = {
  ts: number
  xy: XY
  stepM: number
  entered: Geofence[]
  exited: ZoneExit[]
  zones: Geofence[]
  activity: UnitActivity
  /** status otomatis dari telemetri (operating / delay antri); operator bisa menimpa */
  autoStatus: { status: UnitStatus; reason: string | null }
  loaded: boolean
  limitKmh: number | null
  limitRef: string | null
  roadId: string | null
  cycle: CycleRecord | null
  cycleClose: CycleClose | null
  /** truk bermuatan keluar area buang sebelum selesai buang (C-2) */
  leftLoaded: LeftLoaded | null
  overspeed: OverspeedEvent | null
  overspeedActive: boolean
  idle: IdleSignal | null
  fuel: FuelDelta | null
}

type UnitRt = {
  lastTs: number
  lastXY: XY | null
  lastTotal: number | null
  zones: Map<string, { enteredAt: number; maxSpeed: number }>
  cycle: CycleTracker
  overspeed: OverspeedDetector
  idle: IdleDetector
  inLoadArea: boolean
}

export class TelemetryInterpreter {
  private readonly units = new Map<string, UnitRt>()
  /** posisi excavator terbaru (dari telemetrinya sendiri) */
  private readonly loaderPos = new Map<string, XY>()
  /** truk yang sedang dimuat per excavator */
  private readonly loadingAt = new Map<string, Set<string>>()
  private signs = new Map<string, SpeedSign[]>()

  constructor(
    private readonly proj: LocalProjection,
    private readonly geofences: GeofenceIndex,
    private roads: RoadSegmentGeo[],
    /** titik buang per geofence dumping (dari node) */
    private readonly dumpPoints: Map<string, XY>,
    private rules: InterpreterRules = DEFAULT_INTERPRETER_RULES,
  ) {}

  /** Jalan berubah di Site Editor (worker memuat ulang dari DB). */
  setRoads(roads: RoadSegmentGeo[]) {
    this.roads = roads
  }

  setRules(rules: InterpreterRules) {
    this.rules = rules
  }

  private rt(id: string): UnitRt {
    let r = this.units.get(id)
    if (!r) {
      r = {
        lastTs: 0,
        lastXY: null,
        lastTotal: null,
        zones: new Map(),
        cycle: new CycleTracker(this.rules.ritase),
        overspeed: new OverspeedDetector(this.rules.overspeed),
        idle: new IdleDetector(this.rules.idle),
        inLoadArea: false,
      }
      this.units.set(id, r)
    }
    return r
  }

  /** Waktu sampel terakhir yang diproses untuk unit (ms). 0 kalau belum ada. */
  lastTs(unitId: string): number {
    return this.units.get(unitId)?.lastTs ?? 0
  }

  /** Rambu batas speed berubah (worker memuat ulang dari DB bersama jalan). */
  setSpeedSigns(signs: readonly SpeedSign[]) {
    this.signs = signsBySegment(signs)
  }

  /**
   * Batas speed jalan terdekat (kalau unit memang di jalan). Rambu batas speed yang sudah dilewati
   * searah perjalanan menggantikan batas ruas; tanpa heading cuma batas ruas.
   */
  roadLimit(p: XY, headingDeg?: number): { kmh: number; ref: string; segmentId: string } | null {
    let best: { seg: RoadSegmentGeo; d: number; i: number } | null = null
    for (const s of this.roads) {
      if (!inBBox(p, s.bbox, s.widthM)) continue
      for (let i = 1; i < s.pts.length; i++) {
        const d = distToSegment(p, s.pts[i - 1] as XY, s.pts[i] as XY)
        if (!best || d < best.d) best = { seg: s, d, i }
      }
    }
    if (!best || best.d > best.seg.widthM / 2 + 15) return null
    const signs = this.signs.get(best.seg.id)
    if (signs && headingDeg !== undefined) {
      const { pts } = best.seg
      const a = pts[best.i - 1] as XY
      const b = pts[best.i] as XY
      let offsetM = 0
      for (let k = 1; k < best.i; k++) offsetM += dist(pts[k - 1] as XY, pts[k] as XY)
      const len = dist(a, b)
      const t =
        len === 0
          ? 0
          : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)))
      offsetM += t * len
      let diff = Math.abs(headingDeg - pieceHeading(a, b)) % 360
      if (diff > 180) diff = 360 - diff
      const sign = signLimit(signs, best.seg.id, offsetM, diff <= 90 ? 'forward' : 'reverse')
      if (sign) return { kmh: sign.kmh, ref: sign.id, segmentId: best.seg.id }
    }
    return { kmh: best.seg.speedLimitKmh, ref: best.seg.id, segmentId: best.seg.id }
  }

  process(t: TelemetryV1, meta: UnitMeta): Interpretation | null {
    const r = this.rt(t.unitId)
    const ts = Date.parse(t.ts)
    if (ts <= r.lastTs) return null // telat/duplikat: abaikan (urutan dijaga worker per unit)
    const xy = this.proj.toXY(t.lon, t.lat)
    const gapS = r.lastTs > 0 ? (ts - r.lastTs) / 1000 : 0
    const stepM = r.lastXY && gapS <= MAX_GAP_S * 4 ? dist(r.lastXY, xy) : 0
    const zones = this.geofences.containing(xy)

    // --- zona masuk/keluar
    const entered: Geofence[] = []
    const exited: ZoneExit[] = []
    const ids = new Set(zones.map((z) => z.id))
    for (const z of zones) {
      const cur = r.zones.get(z.id)
      if (!cur) {
        r.zones.set(z.id, { enteredAt: ts, maxSpeed: t.speedKmh })
        entered.push(z)
      } else cur.maxSpeed = Math.max(cur.maxSpeed, t.speedKmh)
    }
    for (const [id, info] of r.zones) {
      if (ids.has(id)) continue
      r.zones.delete(id)
      const g = this.geofences.get(id)
      if (g) exited.push({ geofence: g, enteredAt: info.enteredAt, exitedAt: ts, maxSpeedKmh: info.maxSpeed })
    }

    // --- batas speed & overspeed
    const zoneLimit = this.geofences.zoneLimit(zones)
    const road = this.roadLimit(xy, t.headingDeg)
    let limitKmh: number | null = road?.kmh ?? null
    let limitRef: string | null = road?.ref ?? null
    if (zoneLimit && (limitKmh === null || zoneLimit.kmh < limitKmh)) {
      limitKmh = zoneLimit.kmh
      limitRef = zoneLimit.ref
    }
    let overspeed: OverspeedEvent | null = null
    if (limitKmh !== null) {
      overspeed = r.overspeed.update({ ts, speedKmh: t.speedKmh, limitKmh, limitRef, lon: t.lon, lat: t.lat })
    } else overspeed = r.overspeed.close(ts)

    // --- excavator: simpan posisi
    if (isLoader(meta.cls)) this.loaderPos.set(t.unitId, xy)

    // --- ritase (truk)
    let cycle: CycleRecord | null = null
    let cycleClose: CycleClose | null = null
    let leftLoaded: LeftLoaded | null = null
    let activity: UnitActivity
    let loaded = false
    if (isHauler(meta.cls)) {
      const loadGf = zones.find((z) => z.type === 'loading') ?? null
      const dumpGf = zones.find((z) => z.type === 'dumping') ?? null
      type Side = 'loadGeofenceId' | 'dumpGeofenceId'
      const target = (id: string, side: Side) => (meta.targets ? id === meta.targets[side] : undefined)
      // kotak destination dipetakan ke area kerjanya (kalau lebih dari satu, pilih yang target fleet)
      const parents = zones.flatMap((z) => {
        const p = z.type === 'destination' && z.parentId ? this.geofences.get(z.parentId) : undefined
        return p && this.geofences.destinationOf(p.id)?.id === z.id ? [p] : []
      })
      const pick = (type: 'loading' | 'dumping', side: Side) => {
        const list = parents.filter((p) => p.type === type)
        return list.find((p) => target(p.id, side)) ?? list[0] ?? null
      }
      const dFront = pick('loading', 'loadGeofenceId')
      const dDump = pick('dumping', 'dumpGeofenceId')
      const pairedRef = (g: Geofence, side: Side) => ({
        id: g.id,
        materialCode: g.materialCode,
        loaderUnitId: g.loaderUnitId,
        paired: true,
        target: target(g.id, side),
      })
      // area muat = geofence muat, atau berhenti/antri dalam radius antrian dari excavator
      // (radius cuma untuk area front tanpa kotak destination)
      let loadZone = loadGf
      if (!loadZone && !dFront) {
        const near = this.nearestLoaderZone(xy)
        const slow = t.speedKmh < this.rules.queue.max_speed_kmh
        if (
          near &&
          !this.geofences.destinationOf(near.zone.id) &&
          near.distanceM <= this.rules.queue.radius_m &&
          !r.cycle.loaded &&
          (slow || r.inLoadArea)
        ) {
          loadZone = near.zone
        }
      }
      r.inLoadArea = loadZone !== null
      const loadPaired = loadZone !== null && this.geofences.destinationOf(loadZone.id) !== undefined
      const loaderId = (loadZone ?? dFront)?.loaderUnitId ?? null
      const lp = loaderId ? this.loaderPos.get(loaderId) : undefined
      // front tanpa excavator terpantau (fleet dikunci front, 9 Des): berhenti di dalam area front = di alat muat
      const atLoader = lp ? dist(lp, xy) <= AT_LOADER_M : !loaderId && loadZone !== null
      const dp = dumpGf ? this.dumpPoints.get(dumpGf.id) : undefined
      const atDumpPoint = dp ? dist(dp, xy) <= AT_DUMP_M : false
      const out = r.cycle.update({
        ts,
        speedKmh: t.speedKmh,
        stepM,
        loadZone: loadZone
          ? loadPaired
            ? pairedRef(loadZone, 'loadGeofenceId')
            : { id: loadZone.id, materialCode: loadZone.materialCode, loaderUnitId: loaderId }
          : null,
        dumpZone: dumpGf
          ? this.geofences.destinationOf(dumpGf.id)
            ? pairedRef(dumpGf, 'dumpGeofenceId')
            : { id: dumpGf.id, materialCode: dumpGf.materialCode }
          : null,
        loadQueueZone: dFront ? pairedRef(dFront, 'loadGeofenceId') : null,
        dumpQueueZone: dDump ? pairedRef(dDump, 'dumpGeofenceId') : null,
        atLoader,
        atDumpPoint,
        payload: t.payload ?? null,
        offDuty: meta.opStatus !== undefined && meta.opStatus !== 'operating' && meta.opStatus !== 'delay',
      })
      cycle = out.record ?? null
      cycleClose = out.close ?? null
      leftLoaded = out.leftLoaded ?? null
      activity =
        r.cycle.activity === 'travel'
          ? t.speedKmh > 1
            ? 'travel'
            : t.ignition
              ? 'idle'
              : 'parked'
          : r.cycle.activity
      loaded = r.cycle.loaded
      // catat truk yang sedang dimuat untuk aktivitas excavator
      for (const set of this.loadingAt.values()) set.delete(t.unitId)
      // area berpasangan: muat dihitung di mana pun di W, tapi excavator baru "loading" kalau truk di sampingnya
      if (activity === 'loading' && loaderId && (!loadPaired || atLoader)) {
        const set = this.loadingAt.get(loaderId) ?? new Set<string>()
        set.add(t.unitId)
        this.loadingAt.set(loaderId, set)
      }
    } else if (isLoader(meta.cls)) {
      activity = (this.loadingAt.get(t.unitId)?.size ?? 0) > 0 ? 'loading' : t.ignition ? 'idle' : 'parked'
    } else if (meta.cls === 'dozer' || meta.cls === 'tower_light' || meta.cls === 'genset') {
      // dozer bekerja di tempat; tower light & genset yang hidup memang bekerja (bukan idle)
      activity = t.ignition ? 'working' : 'parked'
    } else {
      activity = t.speedKmh > 1 ? 'travel' : t.ignition ? 'idle' : 'parked'
    }

    // --- idle (di luar area kerja, mesin hidup, diam > 5 menit)
    const excluded = zones.some((z) => this.rules.idle.excluded_geofence_types.includes(z.type))
    const working =
      activity === 'loading' ||
      activity === 'dumping' ||
      activity === 'queue_load' ||
      activity === 'queue_dump' ||
      activity === 'working' ||
      isLoader(meta.cls)
    const notOnDuty = meta.opStatus !== undefined && meta.opStatus !== 'operating'
    const idle = r.idle.update({
      ts,
      speedKmh: t.speedKmh,
      ignition: t.ignition,
      excluded: excluded || working || notOnDuty,
    })

    // --- BBM per jam (pakai selisih totalizer kalau ada)
    let fuel: FuelDelta | null = null
    if (r.lastTs > 0 && gapS > 0 && gapS <= MAX_GAP_S) {
      const fin = ((t.fuelInLph ?? 0) * gapS) / 3600
      const fout = ((t.fuelOutLph ?? 0) * gapS) / 3600
      let used = Math.max(0, fin - fout)
      if (t.fuelTotalL != null && r.lastTotal != null) {
        const diff = t.fuelTotalL - r.lastTotal
        if (diff >= 0 && diff < 10) used = diff
      }
      const isIdle = t.ignition && t.speedKmh < 1 && !working
      fuel = {
        hourStart: Math.floor(ts / 3_600_000) * 3_600_000,
        inL: fin,
        outL: fout,
        usedL: used,
        engineS: t.ignition ? gapS : 0,
        idleS: isIdle ? gapS : 0,
        idleFuelL: isIdle ? used : 0,
        workingS: t.ignition && !isIdle ? gapS : 0,
        distanceM: stepM,
      }
    }
    if (t.fuelTotalL != null) r.lastTotal = t.fuelTotalL

    const autoStatus: Interpretation['autoStatus'] =
      activity === 'queue_load'
        ? { status: 'delay', reason: 'D01' }
        : activity === 'queue_dump'
          ? { status: 'delay', reason: 'D02' }
          : { status: 'operating', reason: null }

    r.lastTs = ts
    r.lastXY = xy
    return {
      ts,
      xy,
      stepM,
      entered,
      exited,
      zones,
      activity,
      autoStatus,
      loaded,
      limitKmh,
      limitRef,
      roadId: road?.segmentId ?? null,
      cycle,
      cycleClose,
      leftLoaded,
      overspeed,
      overspeedActive: r.overspeed.active,
      idle,
      fuel,
    }
  }

  private nearestLoaderZone(p: XY): { zone: Geofence; distanceM: number } | null {
    let best: { zone: Geofence; distanceM: number } | null = null
    for (const g of this.geofences.all()) {
      if (g.type !== 'loading' || !g.isActive || !g.loaderUnitId) continue
      const lp = this.loaderPos.get(g.loaderUnitId)
      if (!lp) continue
      const d = dist(lp, p)
      if (!best || d < best.distanceM) best = { zone: g, distanceM: d }
    }
    return best
  }

  /** State ringkas untuk dipulihkan setelah worker restart. */
  snapshot(): Record<string, unknown> {
    const units: Record<string, unknown> = {}
    for (const [id, r] of this.units) {
      units[id] = {
        lastTs: r.lastTs,
        lastXY: r.lastXY,
        lastTotal: r.lastTotal,
        zones: [...r.zones],
        cycle: r.cycle.snapshot(),
        inLoadArea: r.inLoadArea,
      }
    }
    return { units, loaderPos: [...this.loaderPos] }
  }

  restore(s: Record<string, unknown>) {
    const units = (s.units ?? {}) as Record<string, Record<string, unknown>>
    for (const [id, raw] of Object.entries(units)) {
      const r = this.rt(id)
      r.lastTs = (raw.lastTs as number) ?? 0
      r.lastXY = (raw.lastXY as XY) ?? null
      r.lastTotal = (raw.lastTotal as number) ?? null
      r.zones = new Map((raw.zones as [string, { enteredAt: number; maxSpeed: number }][]) ?? [])
      r.cycle.restore((raw.cycle as Record<string, unknown>) ?? {})
      r.inLoadArea = (raw.inLoadArea as boolean) ?? false
    }
    for (const [id, xy] of (s.loaderPos as [string, XY][]) ?? []) this.loaderPos.set(id, xy)
  }
}

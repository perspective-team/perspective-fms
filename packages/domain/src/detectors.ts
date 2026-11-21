/**
 * Detektor turunan dari telemetri mentah: overspeed, idle, dan ritase (cycle).
 * Murni (tanpa IO). Worker memanggil `update` per sampel berurutan per unit. Waktu dalam ms epoch.
 * Aturan: docs/03-domain-mining.md bagian 4, 6, 7 dan site.json > rules.
 */
import type { OverspeedRules, OverspeedSeverity } from './overspeed'
import { DEFAULT_OVERSPEED_RULES, overspeedSeverity } from './overspeed'

// ------------------------------------------------------------------ overspeed

export type SpeedSample = {
  ts: number
  speedKmh: number
  limitKmh: number
  limitRef: string | null
  lon: number
  lat: number
}

export type OverspeedEvent = {
  startedAt: number
  endedAt: number
  durationS: number
  maxSpeedKmh: number
  avgSpeedKmh: number
  speedLimitKmh: number
  severity: OverspeedSeverity
  zoneRef: string | null
  peak: { lon: number; lat: number }
  path: [number, number][]
}

export class OverspeedDetector {
  private cur: {
    start: number
    last: number
    max: number
    sum: number
    n: number
    limit: number
    ref: string | null
    peak: { lon: number; lat: number }
    path: [number, number][]
  } | null = null

  constructor(private readonly rules: OverspeedRules = DEFAULT_OVERSPEED_RULES) {}

  /** Sedang melewati batas + toleransi (dipakai untuk cincin overspeed di peta). */
  get active(): boolean {
    return this.cur !== null && this.cur.last - this.cur.start >= this.rules.min_duration_s * 1000
  }

  /** Masukkan sampel. Mengembalikan event yang baru selesai (kalau ada). */
  update(s: SpeedSample): OverspeedEvent | null {
    const over = s.speedKmh > s.limitKmh + this.rules.tolerance_kmh
    if (over) {
      if (!this.cur) {
        this.cur = {
          start: s.ts,
          last: s.ts,
          max: s.speedKmh,
          sum: 0,
          n: 0,
          limit: s.limitKmh,
          ref: s.limitRef,
          peak: { lon: s.lon, lat: s.lat },
          path: [],
        }
      }
      const c = this.cur
      c.last = s.ts
      c.sum += s.speedKmh
      c.n += 1
      c.path.push([s.lon, s.lat])
      if (s.speedKmh > c.max) {
        c.max = s.speedKmh
        c.peak = { lon: s.lon, lat: s.lat }
        c.limit = s.limitKmh
        c.ref = s.limitRef
      }
      return null
    }
    return this.close(s.ts)
  }

  /** Tutup paksa (mis. data berhenti). */
  close(endTs: number): OverspeedEvent | null {
    const c = this.cur
    this.cur = null
    if (!c) return null
    const durationS = Math.round((c.last - c.start) / 1000)
    if (durationS < this.rules.min_duration_s) return null
    return {
      startedAt: c.start,
      endedAt: Math.max(c.last, endTs),
      durationS,
      maxSpeedKmh: c.max,
      avgSpeedKmh: c.n ? c.sum / c.n : c.max,
      speedLimitKmh: c.limit,
      severity: overspeedSeverity(c.max, c.limit, this.rules),
      zoneRef: c.ref,
      peak: c.peak,
      path: c.path,
    }
  }
}

// ----------------------------------------------------------------------- idle

export type IdleRules = { min_minutes: number; max_speed_kmh: number }
export type IdleSample = { ts: number; speedKmh: number; ignition: boolean; excluded: boolean }
export type IdleSignal =
  | { kind: 'idle_start'; since: number }
  | { kind: 'idle_end'; since: number; seconds: number }

/** Idle: mesin hidup, speed < 1 km/jam, di luar area kerja, lebih dari 5 menit. */
export class IdleDetector {
  private since: number | null = null
  private reported = false

  constructor(private readonly rules: IdleRules = { min_minutes: 5, max_speed_kmh: 1 }) {}

  get idleSince(): number | null {
    return this.reported ? this.since : null
  }

  update(s: IdleSample): IdleSignal | null {
    const idle = s.ignition && s.speedKmh < this.rules.max_speed_kmh && !s.excluded
    if (!idle) {
      const since = this.since
      const wasReported = this.reported
      this.since = null
      this.reported = false
      return wasReported && since !== null
        ? { kind: 'idle_end', since, seconds: (s.ts - since) / 1000 }
        : null
    }
    if (this.since === null) this.since = s.ts
    if (!this.reported && s.ts - this.since >= this.rules.min_minutes * 60_000) {
      this.reported = true
      return { kind: 'idle_start', since: this.since }
    }
    return null
  }
}

// ---------------------------------------------------------------------- cycle

export type CycleRules = { min_load_dwell_s: number; min_dump_dwell_s: number; max_cycle_min: number }

export const DEFAULT_CYCLE_RULES: CycleRules = {
  min_load_dwell_s: 60,
  min_dump_dwell_s: 25,
  max_cycle_min: 120,
}

export type ZoneRef = {
  id: string
  materialCode: string | null
  loaderUnitId?: string | null
  /** area kerja punya kotak destination: siklus pakai aturan 2 kotak */
  paired?: boolean
  /** area ini target fleet truk saat ini (false = fleet lain, cuma dihitung kalau truk berhenti) */
  target?: boolean
}

export type CycleSample = {
  ts: number
  speedKmh: number
  /** jarak tempuh sejak sampel sebelumnya (m) */
  stepM: number
  loadZone: ZoneRef | null
  dumpZone: ZoneRef | null
  /** truk di kotak destination area front: ZoneRef area front-nya */
  loadQueueZone?: ZoneRef | null
  /** truk di kotak destination processor: ZoneRef processor-nya */
  dumpQueueZone?: ZoneRef | null
  /** truk berhenti di samping excavator (giliran dimuat) */
  atLoader: boolean
  /** truk di titik buang */
  atDumpPoint: boolean
  payload: number | null
  /** unit sedang tidak bertugas (standby/ISHOMA/breakdown): waktunya tidak dihitung ke batas siklus */
  offDuty?: boolean
}

export type CycleActivity =
  | 'queue_load'
  | 'spotting'
  | 'loading'
  | 'hauling'
  | 'queue_dump'
  | 'dumping'
  | 'returning'
  | 'travel'

export type CycleRecord = {
  status: 'valid' | 'suspect'
  suspectReason: string | null
  loadGeofenceId: string | null
  loaderUnitId: string | null
  dumpGeofenceId: string | null
  materialCode: string | null
  queueLoadAt: number | null
  loadStartAt: number | null
  loadEndAt: number
  dumpArriveAt: number | null
  dumpStartAt: number | null
  dumpEndAt: number
  queueLoadS: number | null
  loadS: number | null
  haulS: number | null
  queueDumpS: number | null
  dumpS: number | null
  distanceLoadedM: number
  /** payload terukur tertinggi saat bermuatan (null = pakai nominal) */
  measuredPayload: number | null
}

export type CycleClose = {
  dumpEndAt: number
  cycleEndAt: number
  returnS: number
  totalS: number
  distanceEmptyM: number
}

/** Truk bermuatan mulai buang di area buang tapi keluar sebelum dwell buang cukup: tetap bermuatan (C-2). */
export type LeftLoaded = {
  dumpGeofenceId: string
  dumpStartAt: number
  exitedAt: number
  dwellS: number
}

export type CycleOutput = { record?: CycleRecord; close?: CycleClose; leftLoaded?: LeftLoaded }

const STOP_KMH = 3
/** Berhenti minimal ini (detik, berturut-turut) di kotak fleet lain baru dihitung antri/muat/buang di sana. */
const FOREIGN_STOP_S = 20

export class CycleTracker {
  loaded = false
  private inLoad: ZoneRef | null = null
  private inDump: ZoneRef | null = null
  private queueLoadAt: number | null = null
  private arrivalAt: number | null = null
  private arrivalConfirmed = false
  private reloadDwellS = 0
  private loadStartAt: number | null = null
  private loadDwellS = 0
  private loadEndAt: number | null = null
  private loadZone: ZoneRef | null = null
  private dumpArriveAt: number | null = null
  private dumpStartAt: number | null = null
  private dumpDwellS = 0
  private distLoaded = 0
  private distEmpty = 0
  private maxPayload: number | null = null
  private lastTs: number | null = null
  /** detik tidak bertugas sejak mulai antri muat */
  private offDutyS = 0
  /** ritase terakhir yang menunggu ditutup saat tiba lagi di area muat */
  private openCycle: { dumpEndAt: number; queueLoadAt: number | null } | null = null
  // Aturan 2 kotak. Nilai awal di sini supaya restore() snapshot lama (tanpa field ini) tetap aman.
  /** `inLoad` diisi jalur berpasangan (D atau W front) */
  private loadPaired = false
  /** truk di dalam W front (bukan cuma di D) */
  private inLoadW = false
  private dumpPaired = false
  private inDumpW = false
  /** detik berhenti berturut-turut di kotak fleet lain yang belum dihitung masuk */
  private foreignLoadStopS = 0
  private foreignDumpStopS = 0
  activity: CycleActivity = 'travel'

  constructor(private readonly rules: CycleRules = DEFAULT_CYCLE_RULES) {}

  update(s: CycleSample): CycleOutput {
    const out: CycleOutput = {}
    const dt = this.lastTs === null ? 0 : Math.max(0, (s.ts - this.lastTs) / 1000)
    this.lastTs = s.ts
    const stopped = s.speedKmh < STOP_KMH
    if (s.offDuty) this.offDutyS += dt
    if (this.loaded) this.distLoaded += s.stepM
    else this.distEmpty += s.stepM
    if (this.loaded && s.payload != null) this.maxPayload = Math.max(this.maxPayload ?? 0, s.payload)

    if (this.loadPaired || s.loadQueueZone || s.loadZone?.paired) this.updatePairedLoad(s, stopped, dt, out)
    else this.updateLoad(s, stopped, dt, out)
    if (this.dumpPaired || s.dumpQueueZone || s.dumpZone?.paired) this.updatePairedDump(s, stopped, dt, out)
    else this.updateDump(s, stopped, dt, out)

    this.activity = this.computeActivity(s, stopped)
    return out
  }

  /** Tiba di area muat: tutup siklus sebelumnya, mulai hitung antri. */
  private arrive(at: number, out: CycleOutput) {
    this.arrivalConfirmed = true
    if (this.openCycle) {
      const totalStart = this.openCycle.queueLoadAt ?? this.openCycle.dumpEndAt
      out.close = {
        dumpEndAt: this.openCycle.dumpEndAt,
        cycleEndAt: at,
        returnS: Math.round((at - this.openCycle.dumpEndAt) / 1000),
        totalS: Math.round((at - totalStart) / 1000),
        distanceEmptyM: Math.round(this.distEmpty),
      }
      this.openCycle = null
    }
    this.queueLoadAt = at
    this.offDutyS = 0
    this.distEmpty = 0
  }

  /** Bermuatan tapi dimuat lagi (berhenti di samping excavator): ritase sebelumnya "muat tanpa buang". */
  private reload(s: CycleSample, dt: number, out: CycleOutput) {
    this.reloadDwellS += dt
    if (this.reloadDwellS >= this.rules.min_load_dwell_s) {
      out.record = this.buildRecord(s.ts, 'suspect', 'load_without_dump')
      this.resetLoaded()
      this.openCycle = null
      this.arrivalConfirmed = true
      this.queueLoadAt = s.ts - this.reloadDwellS * 1000
      this.loadStartAt = this.queueLoadAt
      this.loadDwellS = this.reloadDwellS
      return true
    }
    return false
  }

  /** Buang selesai (dwell cukup, keluar area): rekam ritase, truk jadi kosong. */
  private finishDump(s: CycleSample, out: CycleOutput) {
    if (this.loaded) {
      const tooLong =
        this.queueLoadAt !== null &&
        s.ts - this.queueLoadAt - this.offDutyS * 1000 > this.rules.max_cycle_min * 60_000
      out.record = this.buildRecord(s.ts, tooLong ? 'suspect' : 'valid', tooLong ? 'cycle_too_long' : null)
      this.openCycle = { dumpEndAt: s.ts, queueLoadAt: this.queueLoadAt }
    } else {
      out.record = this.buildRecord(s.ts, 'suspect', 'dump_without_load')
      this.openCycle = null
    }
    this.resetLoaded()
    this.distEmpty = 0
  }

  /** Keluar W/area buang dengan dwell kurang: buang batal. Truk bermuatan yang sempat mulai buang = event C-2. */
  private abortDump(s: CycleSample, out: CycleOutput) {
    if (this.loaded && this.inDump && this.dumpStartAt !== null) {
      out.leftLoaded = {
        dumpGeofenceId: this.inDump.id,
        dumpStartAt: this.dumpStartAt,
        exitedAt: s.ts,
        dwellS: Math.round(this.dumpDwellS),
      }
    }
    this.dumpStartAt = null
    this.dumpDwellS = 0
  }

  /**
   * Sisi front, aturan 2 kotak (D = kotak destination, W = area front). Masuk D atau W = tiba (kalau area
   * target fleet atau truk berhenti), di D = antri, di W = muat, dwell diam di mana pun di W, keluar W
   * dengan dwell cukup = bermuatan. D diabaikan saat bermuatan; muat ulang tetap butuh `atLoader`.
   */
  private updatePairedLoad(s: CycleSample, stopped: boolean, dt: number, out: CycleOutput) {
    // snapshot lama: `inLoad` dari jalur lama berarti truk sudah di dalam W
    if (this.inLoad && !this.loadPaired) {
      this.loadPaired = true
      this.inLoadW = !this.loaded
    }
    const w = s.loadZone?.paired ? s.loadZone : null
    if (this.inLoadW && !w) {
      if (!this.loaded && this.loadStartAt !== null && this.loadDwellS >= this.rules.min_load_dwell_s) {
        this.loaded = true
        this.loadEndAt = s.ts
        this.loadZone = this.inLoad
        this.distLoaded = 0
        this.maxPayload = s.payload ?? null
      } else {
        this.loadStartAt = null
        this.loadDwellS = 0
      }
      this.inLoadW = false
    }
    const here = this.loaded ? w : (w ?? s.loadQueueZone ?? null)
    if (this.inLoad && (!here || here.id !== this.inLoad.id)) {
      // keluar D dan W tanpa hasil: tiba dibatalkan
      if (!this.loaded) this.queueLoadAt = null
      this.inLoad = null
      this.loadPaired = false
      this.inLoadW = false
      this.arrivalConfirmed = false
      this.reloadDwellS = 0
    }
    // kotak fleet lain: baru dihitung kalau truk berhenti cukup lama (bukan cuma memberi jalan)
    this.foreignLoadStopS =
      here && !this.inLoad && !this.loaded && here.target === false && stopped
        ? this.foreignLoadStopS + dt
        : 0
    if (
      here &&
      !this.inLoad &&
      (this.loaded || here.target !== false || this.foreignLoadStopS >= FOREIGN_STOP_S)
    ) {
      this.inLoad = here
      this.loadPaired = true
      this.reloadDwellS = 0
      if (!this.loaded) {
        this.loadStartAt = null
        this.loadDwellS = 0
        // tiba dihitung sejak mulai berhenti
        this.arrive(s.ts - this.foreignLoadStopS * 1000, out)
      }
      this.foreignLoadStopS = 0
    }
    if (!this.inLoad || !w) return
    if (this.loaded) {
      if (s.atLoader && stopped && this.reload(s, dt, out)) this.inLoadW = true
      return
    }
    this.inLoadW = true
    if (this.loadStartAt === null) this.loadStartAt = s.ts
    if (stopped) this.loadDwellS += dt
  }

  /**
   * Sisi processor, aturan 2 kotak. Bermuatan: masuk D atau W = tiba, di D = antri buang, di W = buang, diam
   * di mana pun di W; keluar W dengan dwell cukup = 1 rit. Kosong: D diabaikan, buang tanpa muat tetap butuh
   * `atDumpPoint` supaya truk kosong yang tertahan di disposal tidak jadi suspect palsu.
   */
  private updatePairedDump(s: CycleSample, stopped: boolean, dt: number, out: CycleOutput) {
    if (this.inDump && !this.dumpPaired) {
      this.dumpPaired = true
      this.inDumpW = true
    }
    const w = s.dumpZone?.paired ? s.dumpZone : null
    if (this.inDumpW && !w) {
      if (this.dumpDwellS >= this.rules.min_dump_dwell_s) this.finishDump(s, out)
      else this.abortDump(s, out)
      this.inDumpW = false
    }
    const here = w ?? (this.loaded ? (s.dumpQueueZone ?? null) : null)
    if (this.inDump && (!here || here.id !== this.inDump.id)) {
      this.inDump = null
      this.dumpPaired = false
      this.inDumpW = false
      this.dumpArriveAt = null
      this.dumpStartAt = null
      this.dumpDwellS = 0
    }
    this.foreignDumpStopS =
      here && !this.inDump && here.target === false && stopped ? this.foreignDumpStopS + dt : 0
    if (here && !this.inDump && (here.target !== false || this.foreignDumpStopS >= FOREIGN_STOP_S)) {
      this.inDump = here
      this.dumpPaired = true
      this.dumpArriveAt = s.ts - this.foreignDumpStopS * 1000
      this.dumpStartAt = null
      this.dumpDwellS = 0
      this.foreignDumpStopS = 0
    }
    if (!this.inDump || !w) return
    this.inDumpW = true
    // truk kosong, atau processor fleet lain (jalan tembus): buang tetap butuh titik buang
    if ((!this.loaded || this.inDump.target === false) && !(s.atDumpPoint && stopped)) return
    if (this.dumpStartAt === null) this.dumpStartAt = s.ts
    if (stopped) this.dumpDwellS += dt
  }

  /** Jalur lama (area front tanpa kotak destination). */
  private updateLoad(s: CycleSample, stopped: boolean, dt: number, out: CycleOutput) {
    // --- masuk / keluar area muat
    // Truk yang cuma lewat (tidak berhenti) di area muat fleet lain tidak dihitung tiba.
    if (s.loadZone && !this.inLoad) {
      this.inLoad = s.loadZone
      this.arrivalAt = s.ts
      this.arrivalConfirmed = false
      this.reloadDwellS = 0
      if (!this.loaded) {
        this.loadStartAt = null
        this.loadDwellS = 0
      }
    } else if (!s.loadZone && this.inLoad) {
      if (!this.loaded && this.loadStartAt !== null && this.loadDwellS >= this.rules.min_load_dwell_s) {
        this.loaded = true
        this.loadEndAt = s.ts
        this.loadZone = this.inLoad
        this.distLoaded = 0
        this.maxPayload = s.payload ?? null
      }
      this.inLoad = null
      this.arrivalAt = null
    }

    if (this.inLoad && !this.loaded) {
      // tiba di area muat: tutup siklus sebelumnya, mulai hitung antri
      if (!this.arrivalConfirmed && (stopped || s.atLoader) && this.arrivalAt !== null)
        this.arrive(this.arrivalAt, out)
      if (s.atLoader && stopped) {
        if (this.loadStartAt === null) this.loadStartAt = s.ts
        this.loadDwellS += dt
      }
    } else if (this.inLoad && this.loaded && s.atLoader && stopped) {
      this.reload(s, dt, out)
    }
  }

  /** Jalur lama (processor tanpa kotak destination). */
  private updateDump(s: CycleSample, stopped: boolean, dt: number, out: CycleOutput) {
    if (s.dumpZone && !this.inDump) {
      this.inDump = s.dumpZone
      this.dumpArriveAt = s.ts
      this.dumpStartAt = null
      this.dumpDwellS = 0
    } else if (!s.dumpZone && this.inDump) {
      if (this.dumpDwellS >= this.rules.min_dump_dwell_s) this.finishDump(s, out)
      else this.abortDump(s, out)
      this.inDump = null
    }
    if (this.inDump && s.atDumpPoint && stopped) {
      if (this.dumpStartAt === null) this.dumpStartAt = s.ts
      this.dumpDwellS += dt
    }
  }

  // manuver (spotting) sengaja dihitung loading/dumping, permintaan demo 8 Nov; 'spotting' cuma ada di data lama
  private computeActivity(s: CycleSample, stopped: boolean): CycleActivity {
    if (this.loadPaired && this.inLoad && !this.loaded) return this.inLoadW ? 'loading' : 'queue_load'
    if (this.dumpPaired && this.inDump) return this.inDumpW ? 'dumping' : 'queue_dump'
    if (this.inLoad && !this.loaded && this.arrivalConfirmed) {
      if (this.loadStartAt !== null && s.atLoader) return 'loading'
      return stopped ? 'queue_load' : 'loading'
    }
    if (this.inDump) {
      if (this.dumpStartAt !== null && s.atDumpPoint) return 'dumping'
      return stopped ? 'queue_dump' : 'dumping'
    }
    if (this.loaded) return 'hauling'
    return this.openCycle ? 'returning' : 'travel'
  }

  private buildRecord(now: number, status: 'valid' | 'suspect', reason: string | null): CycleRecord {
    const sec = (a: number | null, b: number | null) =>
      a !== null && b !== null ? Math.round((b - a) / 1000) : null
    const loadEndAt = this.loadEndAt ?? now
    return {
      status,
      suspectReason: reason,
      loadGeofenceId: this.loadZone?.id ?? null,
      loaderUnitId: this.loadZone?.loaderUnitId ?? null,
      dumpGeofenceId: reason === 'load_without_dump' ? null : (this.inDump?.id ?? null),
      materialCode: this.loadZone?.materialCode ?? this.inDump?.materialCode ?? null,
      queueLoadAt: this.loaded ? this.queueLoadAt : null,
      loadStartAt: this.loaded ? this.loadStartAt : null,
      loadEndAt,
      dumpArriveAt: this.dumpArriveAt,
      dumpStartAt: this.dumpStartAt,
      dumpEndAt: now,
      queueLoadS: this.loaded ? sec(this.queueLoadAt, this.loadStartAt) : null,
      loadS: this.loaded ? sec(this.loadStartAt, this.loadEndAt) : null,
      haulS: this.loaded ? sec(this.loadEndAt, this.dumpArriveAt) : null,
      queueDumpS: sec(this.dumpArriveAt, this.dumpStartAt),
      dumpS: sec(this.dumpStartAt, now),
      distanceLoadedM: Math.round(this.distLoaded),
      measuredPayload: this.maxPayload,
    }
  }

  private resetLoaded() {
    this.loaded = false
    this.loadEndAt = null
    this.loadZone = null
    this.maxPayload = null
    this.distLoaded = 0
  }

  /** State ringkas untuk disimpan (restart worker tidak memutus siklus). */
  snapshot(): Record<string, unknown> {
    return { ...this } as unknown as Record<string, unknown>
  }

  restore(state: Record<string, unknown>): void {
    Object.assign(this, state, { rules: this.rules })
  }
}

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

export type ZoneRef = { id: string; materialCode: string | null; loaderUnitId?: string | null }

export type CycleSample = {
  ts: number
  speedKmh: number
  /** jarak tempuh sejak sampel sebelumnya (m) */
  stepM: number
  loadZone: ZoneRef | null
  dumpZone: ZoneRef | null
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

export type CycleOutput = { record?: CycleRecord; close?: CycleClose }

const STOP_KMH = 3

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
      if (!this.arrivalConfirmed && (stopped || s.atLoader) && this.arrivalAt !== null) {
        // tiba di area muat: tutup siklus sebelumnya, mulai hitung antri
        this.arrivalConfirmed = true
        if (this.openCycle) {
          const totalStart = this.openCycle.queueLoadAt ?? this.openCycle.dumpEndAt
          out.close = {
            dumpEndAt: this.openCycle.dumpEndAt,
            cycleEndAt: this.arrivalAt,
            returnS: Math.round((this.arrivalAt - this.openCycle.dumpEndAt) / 1000),
            totalS: Math.round((this.arrivalAt - totalStart) / 1000),
            distanceEmptyM: Math.round(this.distEmpty),
          }
          this.openCycle = null
        }
        this.queueLoadAt = this.arrivalAt
        this.offDutyS = 0
        this.distEmpty = 0
      }
      if (s.atLoader && stopped) {
        if (this.loadStartAt === null) this.loadStartAt = s.ts
        this.loadDwellS += dt
      }
    } else if (this.inLoad && this.loaded && s.atLoader && stopped) {
      // bermuatan tapi dimuat lagi: ritase sebelumnya "muat tanpa buang"
      this.reloadDwellS += dt
      if (this.reloadDwellS >= this.rules.min_load_dwell_s) {
        out.record = this.buildRecord(s.ts, 'suspect', 'load_without_dump')
        this.resetLoaded()
        this.openCycle = null
        this.arrivalConfirmed = true
        this.queueLoadAt = s.ts - this.reloadDwellS * 1000
        this.loadStartAt = this.queueLoadAt
        this.loadDwellS = this.reloadDwellS
      }
    }

    // --- masuk / keluar area buang
    if (s.dumpZone && !this.inDump) {
      this.inDump = s.dumpZone
      this.dumpArriveAt = s.ts
      this.dumpStartAt = null
      this.dumpDwellS = 0
    } else if (!s.dumpZone && this.inDump) {
      if (this.dumpDwellS >= this.rules.min_dump_dwell_s) {
        if (this.loaded) {
          const tooLong =
            this.queueLoadAt !== null &&
            s.ts - this.queueLoadAt - this.offDutyS * 1000 > this.rules.max_cycle_min * 60_000
          out.record = this.buildRecord(
            s.ts,
            tooLong ? 'suspect' : 'valid',
            tooLong ? 'cycle_too_long' : null,
          )
          this.openCycle = { dumpEndAt: s.ts, queueLoadAt: this.queueLoadAt }
        } else {
          out.record = this.buildRecord(s.ts, 'suspect', 'dump_without_load')
          this.openCycle = null
        }
        this.resetLoaded()
        this.distEmpty = 0
      }
      this.inDump = null
    }
    if (this.inDump && s.atDumpPoint && stopped) {
      if (this.dumpStartAt === null) this.dumpStartAt = s.ts
      this.dumpDwellS += dt
    }

    this.activity = this.computeActivity(s, stopped)
    return out
  }

  // manuver (spotting) sengaja dihitung loading/dumping, permintaan demo 8 Nov; 'spotting' cuma ada di data lama
  private computeActivity(s: CycleSample, stopped: boolean): CycleActivity {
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

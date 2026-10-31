import { describe, expect, it } from 'vitest'
import { type CycleSample, CycleTracker, IdleDetector, OverspeedDetector } from './detectors'

const T0 = Date.parse('2026-11-05T02:00:00Z')
const s = (sec: number) => T0 + sec * 1000

describe('OverspeedDetector', () => {
  it('SCN-02: 52 km/jam selama 9 detik di batas 40 = event sedang', () => {
    const d = new OverspeedDetector()
    let ev = null
    for (let t = 0; t <= 20; t += 1) {
      const speed = t >= 4 && t <= 13 ? (t === 8 ? 52 : 49) : 36
      ev =
        d.update({ ts: s(t), speedKmh: speed, limitKmh: 40, limitRef: 'E08', lon: 116.85, lat: -0.62 }) ?? ev
    }
    expect(ev).not.toBeNull()
    expect(ev?.maxSpeedKmh).toBe(52)
    expect(ev?.durationS).toBe(9)
    expect(ev?.severity).toBe('major')
    expect(ev?.zoneRef).toBe('E08')
  })

  it('di bawah batas + toleransi atau terlalu singkat tidak dicatat', () => {
    const d = new OverspeedDetector()
    for (let t = 0; t < 30; t++) {
      const r = d.update({
        ts: s(t),
        speedKmh: t < 3 ? 50 : 42,
        limitKmh: 40,
        limitRef: null,
        lon: 0,
        lat: 0,
      })
      expect(r).toBeNull()
    }
  })
})

describe('IdleDetector', () => {
  it('mulai setelah 5 menit, selesai saat jalan lagi', () => {
    const d = new IdleDetector()
    const signals = []
    for (let t = 0; t <= 600; t += 10) {
      const moving = t > 420
      const r = d.update({ ts: s(t), speedKmh: moving ? 20 : 0, ignition: true, excluded: false })
      if (r) signals.push(r)
    }
    expect(signals.map((x) => x.kind)).toEqual(['idle_start', 'idle_end'])
    expect(signals[1]?.kind === 'idle_end' && signals[1].seconds).toBeGreaterThanOrEqual(420)
  })

  it('di area kerja tidak dihitung idle', () => {
    const d = new IdleDetector()
    for (let t = 0; t <= 900; t += 10) {
      expect(d.update({ ts: s(t), speedKmh: 0, ignition: true, excluded: true })).toBeNull()
    }
  })
})

describe('CycleTracker', () => {
  const LZ = { id: 'GF-LZ-02', materialCode: 'OB', loaderUnitId: 'EX-02' }
  const DZ = { id: 'GF-DZ-B1', materialCode: 'OB' }
  const base: Omit<CycleSample, 'ts'> = {
    speedKmh: 30,
    stepM: 16,
    loadZone: null,
    dumpZone: null,
    atLoader: false,
    atDumpPoint: false,
    payload: null,
  }

  /** Satu siklus lengkap: antri 120 dtk, muat 170 dtk, angkut 500 dtk, buang 60 dtk, kembali 400 dtk. */
  function runCycle(tr: CycleTracker, t0: number) {
    const outs: ReturnType<CycleTracker['update']>[] = []
    let t = t0
    const step = (n: number, patch: Partial<CycleSample>) => {
      for (let i = 0; i < n; i += 2) {
        outs.push(tr.update({ ...base, ...patch, ts: s(t) }))
        t += 2
      }
    }
    step(120, { loadZone: LZ, speedKmh: 0, stepM: 0 }) // antri
    step(170, { loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true }) // muat
    step(500, { speedKmh: 25, stepM: 14, payload: 41.2 }) // angkut
    step(60, { dumpZone: DZ, speedKmh: 0, stepM: 0, atDumpPoint: true }) // buang
    step(400, { speedKmh: 35, stepM: 19 }) // kembali
    return { outs, t }
  }

  it('ritase valid dengan durasi per fase, lalu ditutup saat tiba lagi di area muat', () => {
    const tr = new CycleTracker()
    const { outs, t } = runCycle(tr, 0)
    const rec = outs.find((o) => o.record)?.record
    expect(rec?.status).toBe('valid')
    expect(rec?.queueLoadS).toBe(120)
    expect(rec?.loadS).toBeGreaterThanOrEqual(168)
    expect(rec?.dumpGeofenceId).toBe('GF-DZ-B1')
    expect(rec?.measuredPayload).toBeCloseTo(41.2)
    expect(rec?.distanceLoadedM).toBeGreaterThan(3000)
    expect(tr.activity).toBe('returning')
    const next = tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0 })
    expect(next.close?.totalS).toBe(t - 0)
    expect(next.close?.returnS).toBeGreaterThanOrEqual(398)
    expect(tr.activity).toBe('queue_load')
  })

  it('aktivitas mengikuti fase', () => {
    const tr = new CycleTracker()
    tr.update({ ...base, ts: s(0), loadZone: LZ, speedKmh: 0, stepM: 0 })
    expect(tr.activity).toBe('queue_load')
    tr.update({ ...base, ts: s(2), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    expect(tr.activity).toBe('loading')
  })

  it('buang tanpa muat = suspect', () => {
    const tr = new CycleTracker()
    for (let t = 0; t < 60; t += 2)
      tr.update({ ...base, ts: s(t), dumpZone: DZ, speedKmh: 0, stepM: 0, atDumpPoint: true })
    const o = tr.update({ ...base, ts: s(62) })
    expect(o.record?.status).toBe('suspect')
    expect(o.record?.suspectReason).toBe('dump_without_load')
  })

  it('truk bermuatan yang lewat area muat lain tanpa berhenti tidak dianggap muat lagi', () => {
    const tr = new CycleTracker()
    runCycle(tr, 0)
    // muat di LZ lalu lewat LZ lain sambil jalan
    for (let t = 2000; t < 2200; t += 2)
      tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    tr.update({ ...base, ts: s(2202) })
    expect(tr.loaded).toBe(true)
    const OTHER = { id: 'GF-LZ-01', materialCode: 'OB', loaderUnitId: 'EX-01' }
    for (let t = 2204; t < 2260; t += 2) {
      const o = tr.update({ ...base, ts: s(t), loadZone: OTHER, speedKmh: 20, stepM: 11 })
      expect(o.record).toBeUndefined()
    }
    tr.update({ ...base, ts: s(2262) })
    expect(tr.loaded).toBe(true)
  })

  it('dwell muat terlalu singkat tidak dihitung bermuatan', () => {
    const tr = new CycleTracker()
    for (let t = 0; t < 30; t += 2)
      tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    tr.update({ ...base, ts: s(32) })
    expect(tr.loaded).toBe(false)
  })

  it('snapshot & restore melanjutkan siklus', () => {
    const tr = new CycleTracker()
    for (let t = 0; t < 200; t += 2)
      tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    tr.update({ ...base, ts: s(202) })
    const copy = new CycleTracker()
    copy.restore(JSON.parse(JSON.stringify(tr.snapshot())))
    expect(copy.loaded).toBe(true)
  })
})

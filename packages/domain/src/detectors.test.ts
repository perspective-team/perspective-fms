import { describe, expect, it } from 'vitest'
import {
  type CycleActivity,
  type CycleSample,
  CycleTracker,
  IdleDetector,
  OverspeedDetector,
  type ZoneRef,
} from './detectors'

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

  it('C-2 jalur lama: bermuatan berhenti sebentar di titik buang lalu keluar = event, tetap bermuatan', () => {
    const tr = new CycleTracker()
    for (let t = 0; t < 200; t += 2)
      tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    tr.update({ ...base, ts: s(200) })
    // lewat area buang tanpa ke titik buang: bukan event
    for (let t = 202; t < 220; t += 2) tr.update({ ...base, ts: s(t), dumpZone: DZ })
    expect(tr.update({ ...base, ts: s(220) }).leftLoaded).toBeUndefined()
    for (let t = 222; t < 232; t += 2)
      tr.update({ ...base, ts: s(t), dumpZone: DZ, speedKmh: 0, stepM: 0, atDumpPoint: true })
    const o = tr.update({ ...base, ts: s(232) })
    expect(o.leftLoaded).toEqual({
      dumpGeofenceId: 'GF-DZ-B1',
      dumpStartAt: s(222),
      exitedAt: s(232),
      dwellS: 10,
    })
    expect(o.record).toBeUndefined()
    expect(tr.loaded).toBe(true)
  })

  it('dwell muat terlalu singkat tidak dihitung bermuatan', () => {
    const tr = new CycleTracker()
    for (let t = 0; t < 30; t += 2)
      tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    tr.update({ ...base, ts: s(32) })
    expect(tr.loaded).toBe(false)
  })

  it('area tanpa D: record jalur lama tidak berubah (literal dari kode sebelum 2 kotak)', () => {
    const tr = new CycleTracker()
    const { outs, t } = runCycle(tr, 0)
    const rec = outs.find((o) => o.record)?.record
    const next = tr.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0 })
    expect({ rec, close: next.close }).toMatchInlineSnapshot(`
      {
        "close": {
          "cycleEndAt": 1793845250000,
          "distanceEmptyM": 3781,
          "dumpEndAt": 1793844850000,
          "returnS": 400,
          "totalS": 1250,
        },
        "rec": {
          "distanceLoadedM": 3505,
          "dumpArriveAt": 1793844790000,
          "dumpEndAt": 1793844850000,
          "dumpGeofenceId": "GF-DZ-B1",
          "dumpS": 60,
          "dumpStartAt": 1793844790000,
          "haulS": 500,
          "loadEndAt": 1793844290000,
          "loadGeofenceId": "GF-LZ-02",
          "loadS": 170,
          "loadStartAt": 1793844120000,
          "loaderUnitId": "EX-02",
          "materialCode": "OB",
          "measuredPayload": 41.2,
          "queueDumpS": 0,
          "queueLoadAt": 1793844000000,
          "queueLoadS": 120,
          "status": "valid",
          "suspectReason": null,
        },
      }
    `)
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

describe('CycleTracker 2 kotak', () => {
  const W_F: ZoneRef = {
    id: 'GF-LZ-02',
    materialCode: 'OB',
    loaderUnitId: 'EX-02',
    paired: true,
    target: true,
  }
  const W_P: ZoneRef = { id: 'GF-DZ-B1', materialCode: 'OB', paired: true, target: true }
  const base: Omit<CycleSample, 'ts'> = {
    speedKmh: 30,
    stepM: 16,
    loadZone: null,
    dumpZone: null,
    atLoader: false,
    atDumpPoint: false,
    payload: null,
  }

  function driver(tr: CycleTracker, t0: number) {
    const outs: ReturnType<CycleTracker['update']>[] = []
    const acts: CycleActivity[] = []
    let t = t0
    const step = (n: number, patch: Partial<CycleSample>) => {
      for (let i = 0; i < n; i += 2) {
        outs.push(tr.update({ ...base, ...patch, ts: s(t) }))
        if (acts.at(-1) !== tr.activity) acts.push(tr.activity)
        t += 2
      }
    }
    return { outs, acts, step, now: () => t }
  }

  /** D front 90 dtk berhenti, W front 150 dtk, D front 10 dtk, angkut 500, D proc 60, W proc 40, D proc 10, kembali 400. */
  function fullLoop(d: ReturnType<typeof driver>) {
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    d.step(500, { speedKmh: 25, stepM: 14, payload: 41.2 })
    d.step(60, { dumpQueueZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(40, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(10, { dumpQueueZone: W_P, speedKmh: 15, stepM: 8 })
    d.step(400, { speedKmh: 35, stepM: 19 })
  }

  it('putaran penuh: urutan aktivitas queue_load, loading, hauling, queue_dump, dumping, returning', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    fullLoop(d)
    expect(d.acts).toEqual(['queue_load', 'loading', 'hauling', 'queue_dump', 'dumping', 'returning'])
    const recs = d.outs.flatMap((o) => (o.record ? [o.record] : []))
    expect(recs).toHaveLength(1)
    expect(recs[0]).toMatchObject({
      status: 'valid',
      queueLoadS: 90,
      loadS: 150,
      queueDumpS: 60,
      dumpS: 40,
      loadGeofenceId: 'GF-LZ-02',
      dumpGeofenceId: 'GF-DZ-B1',
    })
  })

  it('tiba lagi di D front menutup siklus', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    fullLoop(d)
    const ts = s(d.now())
    const o = tr.update({ ...base, ts, loadQueueZone: W_F, speedKmh: 20, stepM: 11 })
    expect(o.close?.cycleEndAt).toBe(ts)
    expect(tr.activity).toBe('queue_load')
  })

  it('dwell di W tidak perlu dekat excavator / titik buang', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(2, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    expect(tr.loaded).toBe(true)
  })

  it('lewat D fleet lain tanpa berhenti tidak dihitung', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    fullLoop(d)
    const other = { ...W_F, id: 'GF-LZ-01', target: false }
    const from = d.acts.length
    d.step(60, { loadQueueZone: other, speedKmh: 25, stepM: 14 })
    d.step(10, { speedKmh: 25, stepM: 14 })
    expect(d.acts.slice(from)).not.toContain('queue_load')
    expect(d.acts.at(-1)).toBe('returning')
    expect(d.outs.some((o) => o.close)).toBe(false)
    const o = tr.update({ ...base, ts: s(d.now()), loadQueueZone: W_F, speedKmh: 20, stepM: 11 })
    expect(o.close).toBeDefined()
  })

  it('berhenti di D fleet lain dihitung antri', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(30, { loadQueueZone: { ...W_F, id: 'GF-LZ-01', target: false }, speedKmh: 0, stepM: 0 })
    expect(tr.activity).toBe('queue_load')
  })

  it('berhenti sebentar (memberi jalan) di D fleet lain tidak menutup siklus', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    fullLoop(d)
    const from = d.acts.length
    const other = { ...W_F, id: 'GF-LZ-01', target: false }
    d.step(6, { loadQueueZone: other, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: other, speedKmh: 20, stepM: 11 })
    d.step(10, { speedKmh: 25, stepM: 14 })
    expect(d.outs.some((o) => o.close)).toBe(false)
    expect(d.acts.slice(from)).not.toContain('queue_load')
  })

  it('berhenti-jalan di W processor fleet lain tidak mencatat rit di sana', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    const other = { ...W_P, id: 'GF-DZ-T1', target: false }
    // jalan tembus di atas disposal fleet lain: 15 x (4 dtk berhenti, 4 dtk jalan) = 60 dtk berhenti total
    for (let i = 0; i < 15; i++) {
      d.step(4, { dumpZone: other, speedKmh: 0, stepM: 0 })
      d.step(4, { dumpZone: other, speedKmh: 10, stepM: 6 })
    }
    d.step(100, { speedKmh: 25, stepM: 14 })
    expect(d.outs.some((o) => o.record)).toBe(false)
    expect(tr.loaded).toBe(true)
    d.step(60, { dumpQueueZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(40, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(4, { speedKmh: 20, stepM: 11 })
    const recs = d.outs.flatMap((o) => (o.record ? [o.record] : []))
    expect(recs.map((r) => [r.status, r.dumpGeofenceId])).toEqual([['valid', 'GF-DZ-B1']])
  })

  it('C-2: bermuatan keluar W processor sebelum dwell buang cukup = event, tetap bermuatan', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    d.step(100, { speedKmh: 25, stepM: 14 })
    const enter = s(d.now())
    d.step(10, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    const exit = s(d.now())
    d.step(2, { dumpQueueZone: W_P, speedKmh: 15, stepM: 8 })
    const ev = d.outs.flatMap((o) => (o.leftLoaded ? [o.leftLoaded] : []))
    expect(ev).toEqual([{ dumpGeofenceId: 'GF-DZ-B1', dumpStartAt: enter, exitedAt: exit, dwellS: 10 }])
    expect(tr.loaded).toBe(true)
    expect(d.outs.some((o) => o.record)).toBe(false)
    // masuk lagi dan buang sampai selesai: 1 rit valid, tanpa event baru
    d.step(40, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(2, { dumpQueueZone: W_P, speedKmh: 15, stepM: 8 })
    expect(d.outs.filter((o) => o.leftLoaded)).toHaveLength(1)
    expect(d.outs.flatMap((o) => (o.record ? [o.record.status] : []))).toEqual(['valid'])
  })

  it('C-2: truk kosong atau lewat W processor fleet lain tanpa titik buang tidak memicu event', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(10, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(2, { speedKmh: 20, stepM: 11 })
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    d.step(10, { dumpZone: { ...W_P, id: 'GF-DZ-T1', target: false }, speedKmh: 0, stepM: 0 })
    d.step(2, { speedKmh: 20, stepM: 11 })
    expect(d.outs.some((o) => o.leftLoaded)).toBe(false)
  })

  it('berhenti lama di W processor fleet lain: buang tetap butuh titik buang', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    d.step(120, { dumpZone: { ...W_P, id: 'GF-DZ-T1', target: false }, speedKmh: 0, stepM: 0 })
    d.step(4, { speedKmh: 20, stepM: 11 })
    expect(d.outs.some((o) => o.record)).toBe(false)
    expect(tr.loaded).toBe(true)
  })

  it('lewat W front fleet lain tanpa berhenti tidak menutup siklus', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    fullLoop(d)
    d.step(60, { loadZone: { ...W_F, id: 'GF-LZ-01', target: false }, speedKmh: 20, stepM: 11 })
    expect(d.outs.some((o) => o.close)).toBe(false)
    expect(d.acts.at(-1)).toBe('returning')
  })

  it('truk bermuatan keluar front lewat D = hauling, truk kosong keluar processor lewat D = returning', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(90, { loadQueueZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    expect(tr.activity).toBe('hauling')
    d.step(500, { speedKmh: 25, stepM: 14 })
    d.step(60, { dumpQueueZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(40, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(4, { dumpQueueZone: W_P, speedKmh: 15, stepM: 8 })
    expect(tr.loaded).toBe(false)
    expect(tr.activity).toBe('returning')
  })

  it('buang tanpa muat di W berpasangan tetap butuh titik buang', () => {
    const tr = new CycleTracker()
    const d = driver(tr, 0)
    d.step(60, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(4, { speedKmh: 20, stepM: 11 })
    expect(d.outs.some((o) => o.record)).toBe(false)
    d.step(60, { dumpZone: W_P, speedKmh: 0, stepM: 0, atDumpPoint: true })
    d.step(4, { speedKmh: 20, stepM: 11 })
    const rec = d.outs.find((o) => o.record)?.record
    expect(rec?.suspectReason).toBe('dump_without_load')
  })

  it('restore snapshot lama tanpa field berpasangan', () => {
    const LZ = { id: 'GF-LZ-02', materialCode: 'OB', loaderUnitId: 'EX-02' }
    const old = new CycleTracker()
    for (let t = 0; t < 40; t += 2)
      old.update({ ...base, ts: s(t), loadZone: LZ, speedKmh: 0, stepM: 0, atLoader: true })
    expect(old.activity).toBe('loading')
    const snap = JSON.parse(JSON.stringify(old.snapshot())) as Record<string, unknown>
    const fresh = Object.keys(new CycleTracker().snapshot())
    for (const k of ['loadPaired', 'inLoadW', 'dumpPaired', 'inDumpW']) {
      expect(fresh).toContain(k)
      delete snap[k]
    }
    const tr = new CycleTracker()
    tr.restore(snap)
    const d = driver(tr, 40)
    d.step(150, { loadZone: W_F, speedKmh: 0, stepM: 0 })
    d.step(10, { loadQueueZone: W_F, speedKmh: 15, stepM: 8 })
    d.step(500, { speedKmh: 25, stepM: 14 })
    d.step(60, { dumpQueueZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(40, { dumpZone: W_P, speedKmh: 0, stepM: 0 })
    d.step(10, { dumpQueueZone: W_P, speedKmh: 15, stepM: 8 })
    const recs = d.outs.flatMap((o) => (o.record ? [o.record] : []))
    expect(recs).toHaveLength(1)
    expect(recs[0]?.status).toBe('valid')
  })
})

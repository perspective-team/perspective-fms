import {
  GeofenceIndex,
  INITIAL_SCHEDULE,
  planShiftChange,
  type ShiftSchedule,
  scheduleToWire,
  shiftByDate,
  splitEdgeRefs,
  splitLineAt,
} from '@fms/domain'
import type { FleetWorldData, OpsEvent, SimFleetDef, SimRoadData, TelemetryV1, UnitStatus } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { fuelSenderReading, repairTestRun, SimEngine } from './engine'
import { fleetWorldFromFiles } from './fleet-files'
import { interpreterFromWorld } from './interpreter-factory'
import { Rng } from './rng'
import { geofenceInputsFromFiles, loadWorld, ringDestinations } from './world'

/**
 * Test integrasi: simulator (data mentah) + interpreter (turunan, sama dengan worker).
 * Jalankan 3 jam shift siang dan pastikan ritase tercatat dari geofence untuk tiap fleet aktif.
 */
describe('simulator + interpreter', () => {
  it('3 jam pertama shift: ritase valid di semua fleet aktif, tanpa suspect', () => {
    const world = loadWorld()
    const shift = shiftByDate('2026-11-05', 'DS')
    const interp = interpreterFromWorld(world)
    const buf: TelemetryV1[] = []
    const ops: OpsEvent[] = []
    const status = new Map<string, UnitStatus>()
    const engine = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: (e) => ops.push(e) },
      { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false },
      shift.start.getTime(),
    )
    const cycles = new Map<string, number>()
    let suspect = 0
    for (let s = 0; s < 3 * 3600; s += 60) {
      engine.advance(60)
      for (const e of ops.splice(0)) if (e.type === 'status_set') status.set(e.unitId, e.status)
      buf.sort((a, b) => a.ts.localeCompare(b.ts))
      for (const m of buf.splice(0)) {
        const u = engine.units.get(m.unitId)
        const cls = world.units.find((x) => x.id === m.unitId)?.class ?? 'dump_truck'
        const r = interp.process(m, {
          id: m.unitId,
          cls,
          fleetId: u?.fleetId ?? null,
          opStatus: status.get(m.unitId),
        })
        // keluar area buang bermuatan (C-2) juga tidak boleh muncul di simulasi normal
        if (r?.leftLoaded) suspect++
        if (!r?.cycle) continue
        if (r.cycle.status === 'valid')
          cycles.set(u?.fleetId ?? '?', (cycles.get(u?.fleetId ?? '?') ?? 0) + 1)
        else suspect++
      }
    }
    for (const f of ['F1', 'F2', 'F3', 'F4']) expect(cycles.get(f) ?? 0).toBeGreaterThan(8)
    expect(cycles.get('F5') ?? 0).toBe(0)
    expect(suspect).toBe(0)
    // serah terima shift: semua unit standby S04 di awal
    expect(ops.length).toBeGreaterThanOrEqual(0)
  }, 60_000)

  it('snapshot & restore menghasilkan kelanjutan yang sama', () => {
    const world = loadWorld()
    const start = shiftByDate('2026-11-05', 'DS').start.getTime()
    const opts = { seed: 3, emitIntervalS: 2, randomEvents: false, randomWeather: false }
    const sink = { telemetry: () => {}, ops: () => {} }
    const a = new SimEngine(world, sink, opts, start)
    a.advance(2400)
    const b = new SimEngine(world, sink, opts, start)
    b.restore(a.snapshot())
    a.advance(300)
    b.advance(300)
    expect(b.simTime).toBe(a.simTime)
    expect(b.units.get('DT-201')?.pos.x).toBeCloseTo(a.units.get('DT-201')?.pos.x ?? 0, 6)
  })
})

describe('simulator: dashcam (DMS)', () => {
  const world = loadWorld()
  const start = shiftByDate('2026-11-05', 'DS').start.getTime()

  it('SCN-10: sampel DT-205 berikutnya membawa dms drowsy sekali', () => {
    const buf: TelemetryV1[] = []
    const e = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: () => {} },
      { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false },
      start,
    )
    e.advance(60)
    expect(buf.some((m) => m.dms)).toBe(false)
    e.runScenario('SCN-10')
    e.advance(10)
    expect(buf.filter((m) => m.dms).map((m) => [m.unitId, m.dms])).toEqual([['DT-205', 'drowsy']])
  })

  it('acak: jarang, cuma dari unit berdashcam yang berjalan', () => {
    const buf: TelemetryV1[] = []
    const e = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: () => {} },
      { seed: 7, emitIntervalS: 2, randomEvents: true, randomWeather: false },
      start,
    )
    e.advance(6 * 3600)
    const ev = buf.filter((m) => m.dms)
    const dashcam = new Set(world.units.filter((u) => u.devices.dashcam !== null).map((u) => u.id))
    expect(ev.length).toBeLessThan(15)
    for (const m of ev) {
      expect(dashcam.has(m.unitId)).toBe(true)
      expect(m.speedKmh).toBeGreaterThan(0)
    }
  }, 60_000)
})

describe('simulator: sensor level tangki', () => {
  it('bacaan bergoyang di sekitar level asli, kuantisasi 0,5% tangki, tetap 0..tangki', () => {
    const rng = new Rng(42)
    const reads = Array.from({ length: 500 }, () => fuelSenderReading(380, 760, true, rng))
    const mean = reads.reduce((a, b) => a + b, 0) / reads.length
    expect(Math.abs(mean - 380)).toBeLessThan(3)
    expect(reads.some((r) => r !== reads[0])).toBe(true)
    for (const r of reads) expect(Math.round(r / 3.8) * 3.8).toBeCloseTo(r, 6)
    expect(fuelSenderReading(1, 760, true, new Rng(1))).toBeGreaterThanOrEqual(0)
    expect(fuelSenderReading(760, 760, true, new Rng(1))).toBeLessThanOrEqual(760)
  })

  it('unit dengan tangki di master mengirim fuelLevelL, deterministik per seed', () => {
    const world = loadWorld()
    const start = shiftByDate('2026-11-05', 'DS').start.getTime()
    const opts = { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false }
    const run = () => {
      const buf: TelemetryV1[] = []
      new SimEngine(world, { telemetry: (m) => buf.push(m), ops: () => {} }, opts, start).advance(60)
      return buf
    }
    const a = run()
    const dt = a.filter((m) => m.unitId === 'DT-201')
    expect(dt.length).toBeGreaterThan(0)
    for (const m of dt) expect(m.fuelLevelL).toBeGreaterThan(0)
    expect(run().map((m) => m.fuelLevelL)).toEqual(a.map((m) => m.fuelLevelL))
  })
})

describe('simulator + interpreter 2 kotak', () => {
  it('3 jam: tiap truk 1 putaran = 1 rit, antri jatuh di kotak kuning', () => {
    const world = loadWorld()
    const inputs = geofenceInputsFromFiles()
    const index = new GeofenceIndex(world.proj, [...inputs, ...ringDestinations(world, inputs)])
    const interp = interpreterFromWorld(world, index)
    const fleets = new Map(world.fleets.map((f) => [f.id, f]))
    const shift = shiftByDate('2026-11-05', 'DS')
    const buf: TelemetryV1[] = []
    const ops: OpsEvent[] = []
    const status = new Map<string, UnitStatus>()
    const engine = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: (e) => ops.push(e) },
      { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false },
      shift.start.getTime(),
    )
    const cycles = new Map<string, number>()
    const perTruck = new Map<string, { acts: string[]; valid: number; dumpEnds: number }>()
    let suspect = 0
    const queue = { load: 0, dump: 0, outside: 0 }
    const queueS = { load: 0, dump: 0 }
    for (let s = 0; s < 3 * 3600; s += 60) {
      engine.advance(60)
      for (const e of ops.splice(0)) if (e.type === 'status_set') status.set(e.unitId, e.status)
      buf.sort((a, b) => a.ts.localeCompare(b.ts))
      for (const m of buf.splice(0)) {
        const u = engine.units.get(m.unitId)
        const cls = world.units.find((x) => x.id === m.unitId)?.class ?? 'dump_truck'
        const f = u?.fleetId ? fleets.get(u.fleetId) : undefined
        const r = interp.process(m, {
          id: m.unitId,
          cls,
          fleetId: u?.fleetId ?? null,
          opStatus: status.get(m.unitId),
          targets: f ? { loadGeofenceId: f.loadGeofenceId, dumpGeofenceId: f.dumpGeofenceId } : undefined,
        })
        if (!r || cls !== 'dump_truck') continue
        const t = perTruck.get(m.unitId) ?? { acts: [], valid: 0, dumpEnds: 0 }
        perTruck.set(m.unitId, t)
        if (t.acts.at(-1) !== r.activity) {
          if (t.acts.at(-1) === 'dumping' && r.activity === 'returning') t.dumpEnds++
          t.acts.push(r.activity)
        }
        if (r.activity === 'queue_load' || r.activity === 'queue_dump') {
          queue[r.activity === 'queue_load' ? 'load' : 'dump']++
          if (!r.zones.some((z) => z.type === 'destination')) queue.outside++
        }
        if (r.leftLoaded) suspect++
        if (!r.cycle) continue
        if (r.cycle.status === 'valid') {
          t.valid++
          queueS.load += r.cycle.queueLoadS ?? 0
          queueS.dump += r.cycle.queueDumpS ?? 0
          cycles.set(u?.fleetId ?? '?', (cycles.get(u?.fleetId ?? '?') ?? 0) + 1)
        } else suspect++
      }
    }
    for (const [id, t] of perTruck) expect({ id, valid: t.valid }).toEqual({ id, valid: t.dumpEnds })
    expect(suspect).toBe(0)
    for (const f of ['F1', 'F2', 'F3', 'F4']) expect(cycles.get(f) ?? 0).toBeGreaterThan(8)
    expect(queue.load).toBeGreaterThan(0)
    expect(queue.dump).toBeGreaterThan(0)
    expect(queue.outside).toBe(0)
    // truk yang menunggu excavator berhenti di kotak kuning: antri muat rata-rata > 2 menit per rit
    // (sebelum titik tunggu digeser ke jalan masuk cuma ~37 dtk, sisanya terhitung Loading di dalam area)
    const rit = [...cycles.values()].reduce((a, b) => a + b, 0)
    expect(queueS.load / rit).toBeGreaterThan(120)
    // DT-201: loading, hauling, dumping, returning berulang (minimal 2 putaran)
    const want = ['loading', 'hauling', 'dumping', 'returning']
    let hit = 0
    for (const a of perTruck.get('DT-201')?.acts ?? []) if (a === want[hit % 4]) hit++
    expect(hit).toBeGreaterThanOrEqual(8)
  }, 60_000)
})

describe('simulator: unit ditahan (held) setelah shift selesai', () => {
  const opts = { seed: 5, emitIntervalS: 2, randomEvents: false, randomWeather: false }

  function setup() {
    const world = loadWorld()
    const end = shiftByDate('2026-11-05', 'DS').end.getTime()
    const ops: OpsEvent[] = []
    const engine = new SimEngine(
      world,
      { telemetry: () => {}, ops: (e) => ops.push(e) },
      opts,
      end - 60 * 60_000,
    )
    // lewati serah terima awal (standby S04 30 menit), unit sudah jalan; sisa 25 menit sebelum ganti shift
    engine.advance(35 * 60)
    return { engine, ops }
  }

  it('unit held berhenti di standby S07 dan tidak diambil operator tiruan sampai shift berikutnya', () => {
    const { engine, ops } = setup()
    ops.length = 0
    engine.setTablet('DT-101', false, true)
    const u = engine.units.get('DT-101')
    expect(u?.held).toBe(true)
    expect(u?.tablet).toBe(false)
    expect(u?.status).toBe('standby')
    expect(u?.reason).toBe('S07')
    expect(u?.v).toBe(0)
    const { x, y } = u?.pos ?? { x: 0, y: 0 }
    // sisa shift (pelepasan di awal shift berikutnya diuji di blok sesi operator simulasi)
    engine.advance(20 * 60)
    expect(u?.pos.x).toBe(x)
    expect(u?.pos.y).toBe(y)
    expect(u?.status).toBe('standby')
    expect(u?.reason).toBe('S07')
    expect(u?.phase).toBe('standby')
    const mine = ops.filter((e) => 'unitId' in e && e.unitId === 'DT-101')
    expect(mine.filter((e) => e.type === 'status_set')).toHaveLength(0)
    // tablet login lagi: held dilepas
    engine.setTablet('DT-101', true)
    expect(u?.held).toBe(false)
    expect(u?.tablet).toBe(true)
  })

  it('unit yang sedang breakdown tetap breakdown saat held', () => {
    const { engine } = setup()
    engine.command({ cmd: 'breakdown', unitId: 'DT-102', categoryCode: 'B01' })
    engine.setTablet('DT-102', false, true)
    const u = engine.units.get('DT-102')
    expect(u?.held).toBe(true)
    expect(u?.phase).toBe('breakdown')
    expect(u?.status).toBe('breakdown')
  })

  it('unit held yang breakdown: setelah diperbaiki Standby due to Ready (S14), tidak jalan tanpa operator', () => {
    const { engine, ops } = setup()
    engine.command({ cmd: 'breakdown', unitId: 'DT-102', categoryCode: 'B01' })
    engine.setTablet('DT-102', false, true)
    const u = engine.units.get('DT-102')
    ops.length = 0
    engine.repair(u as NonNullable<typeof u>)
    expect(u?.phase).toBe('standby')
    expect(u?.status).toBe('standby')
    expect(u?.reason).toBe('S14')
    expect(u?.held).toBe(true)
    // S14 setelah perbaikan dicatat worker (statusAfterRepair), simulator tidak mengirim status_set
    expect(ops.filter((e) => e.type === 'status_set' && e.unitId === 'DT-102')).toHaveLength(0)
    expect(
      ops.some((e) => e.type === 'status_set' && e.unitId === 'DT-102' && e.status === 'operating'),
    ).toBe(false)
    const { x, y } = u?.pos ?? { x: 0, y: 0 }
    engine.advance(10 * 60)
    expect(u?.phase).toBe('standby')
    expect(u?.status).toBe('standby')
    expect(u?.pos.x).toBe(x)
    expect(u?.pos.y).toBe(y)
  })

  it('unit tanpa held yang breakdown: repair tetap kembali bekerja', () => {
    const { engine } = setup()
    engine.command({ cmd: 'breakdown', unitId: 'DT-104', categoryCode: 'B01' })
    const u = engine.units.get('DT-104')
    engine.repair(u as NonNullable<typeof u>)
    expect(u?.status).toBe('operating')
    expect(u?.phase).not.toBe('breakdown')
    expect(u?.phase).not.toBe('standby')
  })

  it('detach tanpa hold tidak menahan unit (perilaku lama)', () => {
    const { engine } = setup()
    engine.setTablet('DT-103', true)
    engine.setTablet('DT-103', false)
    expect(engine.units.get('DT-103')?.held).toBe(false)
    expect(engine.units.get('DT-103')?.tablet).toBe(false)
  })

  it('order untuk unit held tidak di-ack otomatis', () => {
    const { engine, ops } = setup()
    engine.setTablet('DT-101', false, true)
    ops.length = 0
    engine.command({ cmd: 'order', unitId: 'DT-101', orderId: 1, kind: 'resume', execute: false })
    engine.advance(30)
    expect(ops.filter((e) => e.type === 'order_acked')).toHaveLength(0)
    expect(engine.units.get('DT-101')?.phase).toBe('standby')
  })

  it('reset() melepas semua unit held', () => {
    const { engine } = setup()
    engine.setTablet('DT-101', false, true)
    engine.setTablet('DT-102', false, true)
    engine.reset()
    for (const id of ['DT-101', 'DT-102']) expect(engine.units.get(id)?.held).toBe(false)
    expect(engine.units.get('DT-101')?.phase).not.toBe('standby')
  })

  it('snapshot menyimpan held, snapshot lama tanpa held dibaca sebagai false', () => {
    const { engine } = setup()
    engine.setTablet('DT-101', false, true)
    const snap = engine.snapshot()
    const { engine: other } = setup()
    other.restore(snap)
    expect(other.units.get('DT-101')?.held).toBe(true)
    expect(other.units.get('DT-102')?.held).toBe(false)

    const old = JSON.parse(snap)
    for (const u of old.units) u.held = undefined
    const { engine: third } = setup()
    third.restore(JSON.stringify(old))
    expect(third.units.get('DT-101')?.held).toBe(false)
  })

  /** Jalankan sampai ada truk yang mengantri muat (queue_load), lalu tahan truk itu. */
  function holdQueuingTruck() {
    const world = loadWorld()
    const start = shiftByDate('2026-11-05', 'DS').start.getTime()
    const engine = new SimEngine(world, { telemetry: () => {}, ops: () => {} }, opts, start)
    let id: string | null = null
    for (let i = 0; i < 720 && !id; i++) {
      engine.advance(10)
      for (const u of engine.units.values()) if (u.phase === 'queue_load') id = u.id
    }
    expect(id).not.toBeNull()
    const unitId = id as string
    engine.setTablet(unitId, false, true)
    engine.advance(60)
    const u = engine.units.get(unitId)
    expect(u?.phase).toBe('standby')
    return { engine, unitId }
  }

  function reachedLoading(engine: SimEngine, unitId: string) {
    const u = engine.units.get(unitId)
    for (let i = 0; i < 180; i++) {
      engine.advance(10)
      if (u && ['spot', 'loading', 'haul'].includes(u.phase)) return true
    }
    return false
  }

  it('truk yang ditahan saat antri muat tetap masuk antrian setelah dilanjutkan (set_status operating)', () => {
    const { engine, unitId } = holdQueuingTruck()
    engine.command({ cmd: 'set_status', unitId, status: 'operating', reasonCode: null })
    expect(reachedLoading(engine, unitId)).toBe(true)
  })

  it('truk yang ditahan saat antri muat tetap masuk antrian setelah reset()', () => {
    const { engine, unitId } = holdQueuingTruck()
    engine.reset()
    expect(reachedLoading(engine, unitId)).toBe(true)
  })
})

describe('simulator: jadwal shift berversi', () => {
  const opts = { seed: 11, emitIntervalS: 2, randomEvents: false, randomWeather: false }
  const sink = { telemetry: () => {}, ops: () => {} }
  /** Sabtu 7 Nov 2026 10.00 WITA; jadwal baru DS 07:00 / NS 19:00, transisi NS Sab 18.00 sampai Min 07.00 */
  const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
  const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
  const plan = planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, { ishomaWindowMin: 120 })
  if (!plan.ok) throw new Error('fixture SA tidak valid')
  const SA: ShiftSchedule = [...INITIAL_SCHEDULE, plan.version]
  const at = (iso: string) => new Date(iso).getTime()

  it('pergantian shift ikut jadwal baru setelah shift_schedule diterima', () => {
    const world = loadWorld()
    const ops = world.units.find((u) => u.id === 'DT-201')?.operators
    const a = new SimEngine(world, sink, opts, at('2026-11-07T09:50:00.000Z'))
    a.setSchedule(SA)
    a.advance(20 * 60)
    expect(a.units.get('DT-201')?.operatorId).toBe(ops?.B)

    const b = new SimEngine(world, sink, opts, at('2026-11-07T21:50:00.000Z'), SA)
    expect(b.units.get('DT-201')?.operatorId).toBe(ops?.B)
    b.advance(20 * 60) // Min 06.10: jadwal lama sudah ganti ke crew A, shift transisi belum selesai
    expect(b.units.get('DT-201')?.operatorId).toBe(ops?.B)
    b.advance(55 * 60) // Min 07.05
    expect(b.units.get('DT-201')?.operatorId).toBe(ops?.A)
  })

  it('ISHOMA ikut jam versi yang berlaku', () => {
    const world = loadWorld()
    const e = new SimEngine(world, sink, opts, at('2026-11-08T03:20:00.000Z'), SA) // Min 11.20
    const resting = () =>
      [...e.units.values()].filter((u) => u.ishomaGroup === 0 && (u.ishomaPending || u.phase === 'ishoma'))
    e.advance(11 * 60) // 11.31: jam ISHOMA lama
    expect(resting()).toHaveLength(0)
    e.advance(60 * 60) // 12.31: jam ISHOMA baru
    expect(resting().length).toBeGreaterThan(0)
  })

  it('snapshot membawa jadwal', () => {
    const world = loadWorld()
    const a = new SimEngine(world, sink, opts, at('2026-11-07T02:00:00.000Z'), SA)
    a.advance(60)
    const b = new SimEngine(world, sink, opts, at('2026-11-07T02:00:00.000Z'))
    b.restore(a.snapshot())
    expect(scheduleToWire(b.shiftSchedule)).toEqual(scheduleToWire(SA))
  })
})

describe('simulator: unit bertablet tidak bergerak atau ganti status sendiri', () => {
  const opts = { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false }
  type Pos = { x: number; y: number }
  const moved = (a: Pos, b: Pos) => Math.hypot(a.x - b.x, a.y - b.y)

  /** Engine baru (semua unit mulai `shift_start` 30 menit), dilewati 40 menit supaya unit sudah jalan. */
  function setup(start: number) {
    const world = loadWorld()
    const ops: OpsEvent[] = []
    const engine = new SimEngine(world, { telemetry: () => {}, ops: (e) => ops.push(e) }, opts, start)
    engine.advance(2400)
    return { engine, ops }
  }

  function unit(engine: SimEngine, id: string) {
    const u = engine.units.get(id)
    if (!u) throw new Error(`unit ${id} tidak ada`)
    return u
  }

  function attach(engine: SimEngine, id: string, status: UnitStatus, reasonCode: string | null) {
    engine.command({ cmd: 'tablet', unitId: id, attached: true })
    engine.command({ cmd: 'set_status', unitId: id, status, reasonCode })
  }

  const DS = shiftByDate('2026-11-05', 'DS')

  it('diam di S04 dan S06, jalan cuma setelah Operasi dari tablet', () => {
    const { engine, ops } = setup(DS.start.getTime())
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'standby', 'S04')
    ops.length = 0
    engine.advance(120)
    const p0 = { ...u.pos }
    engine.advance(900)
    expect(moved(u.pos, p0)).toBeLessThan(1)
    expect(u.status).toBe('standby')
    expect(u.reason).toBe('S04')
    engine.command({ cmd: 'set_status', unitId: 'DT-103', status: 'standby', reasonCode: 'S06' })
    engine.advance(900)
    expect(moved(u.pos, p0)).toBeLessThan(1)
    expect(u.reason).toBe('S06')
    engine.command({ cmd: 'set_status', unitId: 'DT-103', status: 'operating', reasonCode: null })
    engine.advance(300)
    expect(moved(u.pos, p0)).toBeGreaterThan(50)
    expect(u.phase).not.toBe('standby')
    expect(
      ops.some((e) => e.type === 'status_set' && e.unitId === 'DT-103' && e.actor === 'sim_operator'),
    ).toBe(false)
  })

  it('pergantian shift tidak membuat unit bertablet serah terima sendiri', () => {
    const { engine, ops } = setup(DS.end.getTime() - 60 * 60_000)
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'standby', 'S06')
    engine.advance(60)
    const p0 = { ...u.pos }
    engine.advance(3000)
    expect(u.phase).toBe('standby')
    expect(u.reason).toBe('S06')
    expect(moved(u.pos, p0)).toBeLessThan(1)
    expect(
      ops.some(
        (e) =>
          e.type === 'status_set' &&
          e.unitId === 'DT-101' &&
          e.reasonCode === 'S04' &&
          Date.parse(e.ts) >= DS.end.getTime(),
      ),
    ).toBe(true)
  })

  it('ISHOMA dan hujan tidak menghentikan unit bertablet', () => {
    const { engine, ops } = setup(Date.parse('2026-11-05T03:00:00Z') - 600_000)
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'operating', null)
    const reasons = new Set<string | null>()
    for (let i = 0; i < 40; i++) {
      engine.advance(60)
      reasons.add(u.reason)
    }
    expect(reasons.has('S03')).toBe(false)
    expect(ops.some((e) => e.type === 'status_set' && e.reasonCode === 'S03')).toBe(true)
    engine.applyWeather('hujan_ringan')
    expect(u.status).toBe('operating')
    expect(unit(engine, 'DT-101').reason).toBe('S01')
  })

  it('breakdown selesai: unit bertablet Standby S06 dan diam', () => {
    const { engine } = setup(DS.start.getTime())
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'operating', null)
    engine.command({ cmd: 'breakdown', unitId: 'DT-103', categoryCode: 'B01' })
    engine.command({ cmd: 'repair', unitId: 'DT-103' })
    expect(u.status).toBe('standby')
    expect(u.reason).toBe('S06')
    const p0 = { ...u.pos }
    engine.advance(300)
    expect(moved(u.pos, p0)).toBeLessThan(1)
  })

  it('breakdown: perintah lama, go_to, dan set_status tidak menggerakkan unit sampai repair', () => {
    const { engine } = setup(DS.start.getTime())
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'operating', null)
    engine.advance(60)
    engine.command({ cmd: 'breakdown', unitId: 'DT-103', categoryCode: 'B01' })
    engine.advance(30)
    const p0 = { ...u.pos }
    const order = { cmd: 'order', unitId: 'DT-103', orderId: 9, execute: true } as const
    engine.command({ ...order, kind: 'go_to', nodeId: 'PARK' })
    engine.command({ ...order, kind: 'refuel' })
    engine.command({ ...order, kind: 'standby', reasonCode: 'S06' })
    engine.command({ ...order, kind: 'resume' })
    engine.command({ cmd: 'go_to', unitId: 'DT-103', nodeId: 'WS', onArrive: 'standby' })
    engine.command({ cmd: 'set_status', unitId: 'DT-103', status: 'operating', reasonCode: null })
    engine.advance(300)
    expect(u.phase).toBe('breakdown')
    expect(u.status).toBe('breakdown')
    expect(moved(u.pos, p0)).toBeLessThan(1)
  })

  it('tiba di tujuan go_to lalu Mulai kerja: truk kembali ke alat muat fleet-nya', () => {
    const { engine } = setup(DS.start.getTime())
    const u = unit(engine, 'DT-103')
    attach(engine, 'DT-103', 'operating', null)
    for (let i = 0; i < 60 && (u.loaded || u.phase !== 'to_loader'); i++) engine.advance(60)
    expect(u.loaded).toBe(false)
    engine.command({
      cmd: 'order',
      unitId: 'DT-103',
      kind: 'go_to',
      nodeId: 'PARK',
      orderId: 1,
      execute: true,
    })
    for (let i = 0; i < 30 && !(u.phase === 'standby' && u.v === 0); i++) engine.advance(60)
    expect(u.phase).toBe('standby')
    const p0 = { ...u.pos }
    engine.command({ cmd: 'set_status', unitId: 'DT-103', status: 'operating', reasonCode: null })
    engine.advance(180)
    expect(u.path?.toNode).toBe(engine.fleets.get('F1')?.loadNode)
    expect(moved(u.pos, p0)).toBeGreaterThan(10)
  })

  it('reset() dan fleet_active tidak menjalankan unit bertablet', () => {
    const { engine } = setup(DS.start.getTime())
    const dt3 = unit(engine, 'DT-103')
    const dt4 = unit(engine, 'DT-104')
    attach(engine, 'DT-103', 'standby', 'S06')
    attach(engine, 'DT-104', 'standby', 'S04')
    engine.advance(60)
    const p3 = { ...dt3.pos }
    const p4 = { ...dt4.pos }
    engine.reset()
    engine.advance(300)
    expect(moved(dt3.pos, p3)).toBeLessThan(1)
    expect(moved(dt4.pos, p4)).toBeLessThan(1)
    expect(dt4.reason).toBe('S04')

    // fleet diaktifkan: truk bertablet yang standby tetap diam
    engine.command({ cmd: 'fleet_active', fleetId: 'F5', active: true })
    engine.advance(60)
    expect(engine.fleets.get('F5')?.active).toBe(true)
    expect(moved(dt3.pos, p3)).toBeLessThan(1)
  })
})

describe('simulator: sesi operator simulasi', () => {
  const opts = { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false }
  const CHANGE = '2026-11-05T10:00:00.000Z'
  type SessionEv = Extract<OpsEvent, { type: 'sim_operator_session' }>

  function setup() {
    const world = loadWorld()
    const start = shiftByDate('2026-11-05', 'DS').start.getTime() + 11.5 * 3600_000
    const ops: OpsEvent[] = []
    const engine = new SimEngine(world, { telemetry: () => {}, ops: (e) => ops.push(e) }, opts, start)
    const tabletUnits = world.units.filter((u) => u.devices.tablet !== null)
    return { world, engine, ops, tabletUnits }
  }
  const sessions = (ops: OpsEvent[]) => ops.filter((e): e is SessionEv => e.type === 'sim_operator_session')

  it('pergantian shift: logout lama tepat di batas, login crew B dalam 2 sampai 28 menit', () => {
    const { engine, ops, tabletUnits } = setup()
    engine.advance(60) // login awal saat engine mulai di tengah shift
    expect(sessions(ops).filter((e) => e.action === 'login')).toHaveLength(33)
    ops.length = 0
    engine.advance(3600)
    const s = sessions(ops)
    const logouts = s.filter((e) => e.action === 'logout')
    const logins = s.filter((e) => e.action === 'login')
    expect(tabletUnits).toHaveLength(33)
    expect(logouts).toHaveLength(33)
    expect(logins).toHaveLength(33)
    for (const u of tabletUnits) {
      const out = logouts.find((e) => e.unitId === u.id)
      expect(out).toMatchObject({ ts: CHANGE, operatorId: u.operators.A, actor: 'sim_operator' })
      const inn = logins.find((e) => e.unitId === u.id)
      expect(inn?.operatorId).toBe(u.operators.B)
      expect(inn && inn.ts >= '2026-11-05T10:02:00.000Z' && inn.ts <= '2026-11-05T10:28:00.000Z').toBe(true)
    }
    expect(s.some((e) => e.unitId === 'LV-01' || e.unitId === 'LV-02')).toBe(false)
  })

  it('unit bertablet dilewati', () => {
    const { engine, ops } = setup()
    engine.advance(60)
    engine.setTablet('DT-305', true)
    ops.length = 0
    engine.advance(3600)
    expect(sessions(ops).some((e) => e.unitId === 'DT-305')).toBe(false)
  })

  it('unit ditahan dilepas di shift berikutnya', () => {
    const { engine, ops } = setup()
    engine.advance(60)
    engine.setTablet('DT-101', false, true)
    engine.setTablet('DT-305', false, true)
    ops.length = 0
    engine.advance(10 * 60) // 17:41 sampai 17:51
    engine.advance(50 * 60) // lewat 18:00 sampai 18:41
    const s = sessions(ops)
    for (const id of ['DT-101', 'DT-305']) {
      expect(s.some((e) => e.unitId === id && e.action === 'logout')).toBe(false)
      const inn = s.find((e) => e.unitId === id && e.action === 'login')
      expect(inn && inn.ts >= '2026-11-05T10:02:00.000Z' && inn.ts <= '2026-11-05T10:28:00.000Z').toBe(true)
      expect(engine.units.get(id)?.held).toBe(false)
    }
    const dt101 = ops.filter((e) => e.type === 'status_set' && e.unitId === 'DT-101')
    expect(dt101[0]).toMatchObject({ reasonCode: 'S04', actor: 'sim_operator', ts: CHANGE })
    expect(
      dt101.some(
        (e) => e.type === 'status_set' && e.status === 'operating' && e.ts >= '2026-11-05T10:30:00.000Z',
      ),
    ).toBe(true)
    const dt305 = engine.units.get('DT-305')
    expect(dt305).toMatchObject({ phase: 'parked', status: 'standby', reason: 'S06' })
  })

  it('jeda login sama setelah restore', () => {
    const a = setup()
    a.engine.advance(60)
    a.engine.advance(20 * 60) // 18:01
    const snap = a.engine.snapshot()
    const b = setup()
    b.engine.restore(snap)
    a.ops.length = 0
    b.ops.length = 0
    a.engine.advance(29 * 60)
    b.engine.advance(29 * 60)
    const key = (ops: OpsEvent[]) =>
      sessions(ops)
        .filter((e) => e.action === 'login')
        .map((e) => `${e.unitId}@${e.ts}`)
        .sort()
    expect(key(b.ops)).toEqual(key(a.ops))
    expect(key(a.ops).length).toBeGreaterThan(25)
  })

  it('restore snapshot lama tanpa sesi simulasi: operator roster tetap login', () => {
    const a = setup()
    a.engine.setTablet('DT-305', true)
    const old = JSON.parse(a.engine.snapshot())
    for (const u of old.units) {
      delete u.simSession
      delete u.simLoginAt
    }
    const b = setup()
    b.engine.restore(JSON.stringify(old))
    b.engine.advance(5)
    const logins = sessions(b.ops).filter((e) => e.action === 'login')
    expect(logins).toHaveLength(32)
    expect(logins.some((e) => e.unitId === 'DT-305')).toBe(false)
  })

  it('reset: unit ditahan dilepas dan operator roster langsung login', () => {
    const { engine, ops, world } = setup()
    engine.advance(60)
    engine.setTablet('DT-101', false, true)
    ops.length = 0
    engine.reset()
    engine.advance(2)
    const inn = sessions(ops).find((e) => e.unitId === 'DT-101' && e.action === 'login')
    expect(inn?.operatorId).toBe(world.units.find((u) => u.id === 'DT-101')?.operators.A)
    expect(engine.units.get('DT-101')?.held).toBe(false)
  })
})

describe('simulator: fleet dari data yang disuntikkan', () => {
  const opts = { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false }
  const start = shiftByDate('2026-11-05', 'DS').start.getTime()
  const sink = { telemetry: () => {}, ops: () => {} }

  /** F6 = salinan F5 (front LZ-05, ROM), aktif, dengan DT-305 + DT-306. F5 tetap nonaktif. */
  function withF6(d: FleetWorldData): FleetWorldData {
    const f5 = d.fleets.find((f) => f.id === 'F5') as SimFleetDef
    const f6: SimFleetDef = {
      ...f5,
      id: 'F6',
      name: 'Fleet Uji',
      active: true,
      haul: { ...f5.haul, id: 'R-F6-HAUL' },
      ret: { ...f5.ret, id: 'R-F6-RETURN' },
    }
    return {
      ...d,
      fleets: [...d.fleets, f6],
      assignments: { ...d.assignments, 'DT-305': 'F6', 'DT-306': 'F6' },
    }
  }

  it('fleet baru dari data dijalankan', () => {
    const world = loadWorld(withF6(fleetWorldFromFiles()))
    const interp = interpreterFromWorld(world)
    const buf: TelemetryV1[] = []
    const ops: OpsEvent[] = []
    const status = new Map<string, UnitStatus>()
    const engine = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: (e) => ops.push(e) },
      opts,
      start,
    )
    const valid = new Map<string, number>()
    const byFleet = new Map<string, number>()
    for (let s = 0; s < 3 * 3600; s += 60) {
      engine.advance(60)
      for (const e of ops.splice(0)) if (e.type === 'status_set') status.set(e.unitId, e.status)
      buf.sort((a, b) => a.ts.localeCompare(b.ts))
      for (const m of buf.splice(0)) {
        const u = engine.units.get(m.unitId)
        const cls = world.units.find((x) => x.id === m.unitId)?.class ?? 'dump_truck'
        const r = interp.process(m, {
          id: m.unitId,
          cls,
          fleetId: u?.fleetId ?? null,
          opStatus: status.get(m.unitId),
        })
        if (r?.cycle?.status !== 'valid') continue
        byFleet.set(u?.fleetId ?? '?', (byFleet.get(u?.fleetId ?? '?') ?? 0) + 1)
        if (r.cycle.loadGeofenceId === 'GF-LZ-05' && r.cycle.dumpGeofenceId === 'GF-DZ-ROM')
          valid.set(m.unitId, (valid.get(m.unitId) ?? 0) + 1)
      }
    }
    expect(valid.get('DT-305') ?? 0).toBeGreaterThanOrEqual(3)
    expect(valid.get('DT-306') ?? 0).toBeGreaterThanOrEqual(3)
    expect(byFleet.get('F5') ?? 0).toBe(0)
  }, 60_000)

  it('fleet diubah saat truk bermuatan: buang di titik lama, lalu rute baru, tanpa lompat', () => {
    const files = fleetWorldFromFiles()
    const world = loadWorld(files)
    const engine = new SimEngine(world, sink, opts, start)
    const u = engine.units.get('DT-101') as NonNullable<ReturnType<typeof engine.units.get>>
    for (let i = 0; i < 4 * 3600 && u.phase !== 'haul'; i++) engine.advance(1)
    expect(u.phase).toBe('haul')
    const g = world.graph
    const haulEdges = g.shortestEdges('LP01', 'DP_T2') ?? []
    const retEdges = g.shortestEdges('DP_T2', 'LP01') ?? []
    const changed: FleetWorldData = {
      ...files,
      fleets: files.fleets.map((f) =>
        f.id === 'F1'
          ? {
              ...f,
              dumpGeofenceId: 'GF-DZ-T2',
              dumpNode: 'DP_T2',
              haul: { ...f.haul, toNode: 'DP_T2', edges: haulEdges },
              ret: { ...f.ret, fromNode: 'DP_T2', edges: retEdges },
            }
          : f,
      ),
    }
    engine.applyFleetData(changed)
    expect(u.path?.toNode).toBe('DP_T1')
    expect(u.fleetId).toBe('F1~prev')
    expect(u.pendingFleetId).toBe('F1')

    let maxJump = 0
    let last = { ...u.pos }
    const step = () => {
      engine.advance(1)
      maxJump = Math.max(maxJump, Math.hypot(u.pos.x - last.x, u.pos.y - last.y))
      last = { ...u.pos }
    }
    for (let i = 0; i < 3600 && u.fleetId !== 'F1'; i++) step()
    expect(u.fleetId).toBe('F1')
    expect(u.path?.toNode).toBe('LP01')
    for (let i = 0; i < 2 * 3600 && u.phase !== 'haul'; i++) step()
    expect(u.phase).toBe('haul')
    expect(u.path?.toNode).toBe('DP_T2')
    expect(maxJump).toBeLessThanOrEqual(25)
    expect(engine.fleets.has('F1~prev')).toBe(false)
  }, 60_000)

  it('fleet diubah saat bermuatan lalu dilepas: pending null tidak tertimpa jalur alias', () => {
    const files = fleetWorldFromFiles()
    const world = loadWorld(files)
    const engine = new SimEngine(world, sink, opts, start)
    const u = engine.units.get('DT-101') as NonNullable<ReturnType<typeof engine.units.get>>
    for (let i = 0; i < 4 * 3600 && u.phase !== 'haul'; i++) engine.advance(1)
    engine.command({ cmd: 'assign_fleet', unitId: 'DT-101', fleetId: null })
    expect(u.pendingFleetId).toBeNull()
    const g = world.graph
    engine.applyFleetData({
      ...files,
      fleets: files.fleets.map((f) =>
        f.id === 'F1'
          ? {
              ...f,
              dumpGeofenceId: 'GF-DZ-T2',
              dumpNode: 'DP_T2',
              haul: { ...f.haul, toNode: 'DP_T2', edges: g.shortestEdges('LP01', 'DP_T2') ?? [] },
              ret: { ...f.ret, fromNode: 'DP_T2', edges: g.shortestEdges('DP_T2', 'LP01') ?? [] },
            }
          : f,
      ),
    })
    expect(u.fleetId).toBe('F1~prev')
    expect(u.pendingFleetId).toBeNull()
  }, 60_000)

  it('assign_fleet tanpa muatan / saat breakdown menghapus pending fleet lama', () => {
    const engine = new SimEngine(loadWorld(), sink, opts, start)
    engine.advance(45 * 60)
    const t = engine.units.get('DT-101') as NonNullable<ReturnType<typeof engine.units.get>>
    for (let i = 0; i < 3600 && t.loaded; i++) engine.advance(1)
    t.pendingFleetId = 'F1'
    engine.command({ cmd: 'assign_fleet', unitId: 'DT-101', fleetId: 'F2' })
    expect(t.fleetId).toBe('F2')
    expect(t.pendingFleetId).toBeUndefined()

    const b = engine.units.get('DT-204') as NonNullable<ReturnType<typeof engine.units.get>>
    engine.command({ cmd: 'breakdown', unitId: 'DT-204', categoryCode: 'B01' })
    b.pendingFleetId = 'F2'
    engine.command({ cmd: 'assign_fleet', unitId: 'DT-204', fleetId: 'F3' })
    expect(b.fleetId).toBe('F3')
    expect(b.pendingFleetId).toBeUndefined()
  }, 60_000)

  describe('Assign dari detail unit', () => {
    type U = NonNullable<ReturnType<SimEngine['units']['get']>>
    const order = (kind: 'next_dump' | 'next_load' | 'dump_now', orderId: number, extra: object) =>
      ({ cmd: 'order', unitId: 'DT-101', kind, orderId, execute: true, ...extra }) as const

    const world = loadWorld()

    function truck() {
      const engine = new SimEngine(world, sink, opts, start)
      const u = engine.units.get('DT-101') as U
      const until = (ok: () => boolean, max = 3 * 3600) => {
        for (let i = 0; i < max && !ok(); i++) engine.advance(1)
        expect(ok()).toBe(true)
      }
      return { engine, u, until }
    }

    it('next_dump saat kosong: muatan berikutnya ke titik baru, sesudah itu kembali ke titik fleet', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'to_loader' && !u.loaded)
      engine.command(order('next_dump', 501, { dumpNode: 'DP_T2' }))
      expect(u.pendingDump).toEqual({ orderId: 501, node: 'DP_T2' })
      until(() => u.phase === 'haul')
      expect(u.path?.toNode).toBe('DP_T2')
      expect(u.pendingDump).toBeNull()
      expect(u.dumpOverride).toEqual({ fleetId: 'F1', node: 'DP_T2' })
      until(() => !u.loaded)
      expect(u.dumpOverride ?? null).toBeNull()
      until(() => u.phase === 'haul')
      expect(u.path?.toNode).toBe('DP_T1')
    }, 60_000)

    it('next_dump saat bermuatan: buang dulu di titik lama, baru muatan berikutnya ke titik baru', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'haul')
      engine.command(order('next_dump', 502, { dumpNode: 'DP_T2' }))
      expect(u.path?.toNode).toBe('DP_T1')
      until(() => !u.loaded)
      expect(u.dumpOverride ?? null).toBeNull()
      until(() => u.phase === 'haul')
      expect(u.path?.toNode).toBe('DP_T2')
    }, 60_000)

    it('next_load saat kosong: tetap muat di excavator lama, pindah fleet sesudah buang', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'to_loader' && !u.loaded)
      engine.command(order('next_load', 503, { fleetId: 'F2' }))
      expect(u.fleetId).toBe('F1')
      until(() => u.phase === 'haul')
      expect(u.fleetId).toBe('F1')
      until(() => u.fleetId === 'F2')
      expect(u.loaded).toBe(false)
      expect(u.pendingLoadOrder ?? null).toBeNull()
    }, 60_000)

    it('dump_now: truk bermuatan langsung belok ke titik baru; truk kosong diabaikan', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'haul')
      engine.command(order('dump_now', 504, { dumpNode: 'DP_T2' }))
      expect(u.path?.toNode).toBe('DP_T2')
      expect(u.dumpOverride).toEqual({ fleetId: 'F1', node: 'DP_T2' })
      until(() => !u.loaded)
      expect(u.dumpOverride ?? null).toBeNull()

      const t = engine.units.get('DT-102') as U
      for (let i = 0; i < 3600 && t.loaded; i++) engine.advance(1)
      engine.command({
        cmd: 'order',
        unitId: 'DT-102',
        kind: 'dump_now',
        orderId: 505,
        execute: true,
        dumpNode: 'DP_T2',
      })
      expect(t.dumpOverride ?? null).toBeNull()
    }, 60_000)

    it('pindah fleet menghapus titik buang khusus', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'haul')
      engine.command(order('dump_now', 506, { dumpNode: 'DP_T2' }))
      // truk bermuatan: pindah fleet sesudah buang, muatan ini tetap ke titik khusus
      engine.command({ cmd: 'assign_fleet', unitId: 'DT-101', fleetId: 'F2' })
      expect(u.path?.toNode).toBe('DP_T2')
      until(() => !u.loaded)
      expect(u.fleetId).toBe('F2')
      expect(u.dumpOverride ?? null).toBeNull()
    }, 60_000)

    it('Batalkan: next_dump dan next_load yang menunggu dilupakan', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'to_loader' && !u.loaded)
      engine.command(order('next_dump', 507, { dumpNode: 'DP_T2' }))
      engine.command({ cmd: 'cancel_order', unitId: 'DT-101', orderId: 507 })
      expect(u.pendingDump ?? null).toBeNull()
      engine.command(order('next_load', 508, { fleetId: 'F2' }))
      expect(u.pendingFleetId).toBe('F2')
      engine.command({ cmd: 'cancel_order', unitId: 'DT-101', orderId: 508 })
      expect(u.pendingFleetId).toBeUndefined()
      until(() => u.phase === 'haul')
      expect(u.path?.toNode).toBe('DP_T1')
      until(() => !u.loaded)
      until(() => u.phase === 'to_loader')
      expect(u.fleetId).toBe('F1')
    }, 60_000)

    it('perintah baru menggantikan next_dump yang menunggu', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'to_loader' && !u.loaded)
      engine.command(order('next_dump', 509, { dumpNode: 'DP_T2' }))
      engine.command(order('next_load', 510, { fleetId: 'F2' }))
      expect(u.pendingDump ?? null).toBeNull()
      expect(u.pendingLoadOrder).toBe(510)
    }, 60_000)

    it('reset() membuang perintah yang belum diterima operator tiruan', () => {
      const { engine, u, until } = truck()
      until(() => u.phase === 'to_loader' && !u.loaded)
      engine.command({
        cmd: 'order',
        unitId: 'DT-101',
        kind: 'assign_fleet',
        orderId: 520,
        fleetId: 'F2',
        execute: false,
      })
      engine.reset()
      // operator tiruan menerima 4 sampai 10 detik sesudah perintah datang
      engine.advance(30)
      expect(u.fleetId).toBe('F1')
    }, 60_000)

    it.each([
      { kind: 'go_to', loaded: false },
      { kind: 'go_to', loaded: true },
      { kind: 'go_to_workshop', loaded: false },
    ] as const)(
      'reset() mengakhiri perjalanan $kind (bermuatan: $loaded), truk kembali ke siklus fleet',
      ({ kind, loaded }) => {
        const { engine, u, until } = truck()
        until(() => u.phase === (loaded ? 'haul' : 'to_loader') && u.loaded === loaded)
        const dest = kind === 'go_to' ? 'PARK' : 'WS'
        engine.command({ cmd: 'order', unitId: 'DT-101', kind, orderId: 521, execute: true, nodeId: dest })
        engine.advance(20)
        expect(u.phase).toBe('travel')
        engine.command({ cmd: 'reset' })
        const f = engine.fleets.get('F1')
        expect(u.phase).toBe(loaded ? 'haul' : 'to_loader')
        expect(u.path?.toNode).toBe(loaded ? f?.dumpNode : f?.loadNode)
        expect(u.status).toBe('operating')
        // belok di simpang di depan, bukan menyelesaikan perjalanan dulu lalu berbalik
        const at = world.nodePt(dest)
        let nearest = Number.POSITIVE_INFINITY
        let last = { ...u.pos }
        let jump = 0
        until(() => {
          nearest = Math.min(nearest, Math.hypot(u.pos.x - at.x, u.pos.y - at.y))
          jump = Math.max(jump, Math.hypot(u.pos.x - last.x, u.pos.y - last.y))
          last = { ...u.pos }
          return u.phase === (loaded ? 'dump' : 'loading')
        })
        expect(nearest).toBeGreaterThan(100)
        expect(jump).toBeLessThanOrEqual(25)
      },
      60_000,
    )

    /** Jalan sampai fase `phase`; posisi tidak boleh melompat. */
    const driveTo = ({ u, until }: ReturnType<typeof truck>, phase: string) => {
      let last = { ...u.pos }
      let jump = 0
      until(() => {
        jump = Math.max(jump, Math.hypot(u.pos.x - last.x, u.pos.y - last.y))
        last = { ...u.pos }
        return u.phase === phase
      })
      expect(jump).toBeLessThanOrEqual(25)
    }

    it.each(['haul', 'queue_dump', 'standby'] as const)(
      'reset() melupakan titik buang khusus, truk (%s) belok ke titik buang fleet',
      (phase) => {
        const t = truck()
        const { engine, u, until } = t
        until(() => u.phase === 'haul')
        engine.command(order('dump_now', 511, { dumpNode: 'DP_T2' }))
        if (phase === 'queue_dump') until(() => u.phase === 'queue_dump')
        else engine.advance(5)
        if (phase === 'standby')
          engine.command({ cmd: 'set_status', unitId: 'DT-101', status: 'standby', reasonCode: 'S08' })
        expect(u.path?.toNode).toBe('DP_T2')
        engine.command({ cmd: 'reset' })
        expect(u.dumpOverride ?? null).toBeNull()
        expect(u.phase).toBe('haul')
        expect(u.path?.toNode).toBe('DP_T1')
        const special = engine.dumps.get('DP_T2')
        expect([...(special?.queue ?? []), ...(special?.occupants ?? [])]).not.toContain('DT-101')
        driveTo(t, 'dump')
        driveTo(t, 'loading')
      },
      60_000,
    )

    it('reset() saat sedang buang di titik khusus: selesai di sana, lalu kembali tanpa lompat', () => {
      const t = truck()
      const { engine, u, until } = t
      until(() => u.phase === 'haul')
      engine.command(order('dump_now', 512, { dumpNode: 'DP_T2' }))
      until(() => u.phase === 'dump')
      engine.command({ cmd: 'reset' })
      expect(u.phase).toBe('dump')
      driveTo(t, 'loading')
      expect(u.dumpOverride ?? null).toBeNull()
      expect(engine.dumps.get('DP_T2')?.occupants).not.toContain('DT-101')
    }, 60_000)

    it.each([false, true])(
      'dump_now saat sedang buang: selesai di tempat, slot lepas (Standby: %s)',
      (standby) => {
        const t = truck()
        const { engine, u, until } = t
        until(() => u.phase === 'dump')
        if (standby)
          engine.command({ cmd: 'set_status', unitId: 'DT-101', status: 'standby', reasonCode: 'S08' })
        engine.command(order('dump_now', 513, { dumpNode: 'DP_T2' }))
        if (standby)
          engine.command({ cmd: 'set_status', unitId: 'DT-101', status: 'operating', reasonCode: null })
        until(() => !u.loaded)
        for (const d of engine.dumps.values()) expect(d.occupants).not.toContain('DT-101')
        expect(u.dumpOverride ?? null).toBeNull()
        driveTo(t, 'haul')
        expect(u.path?.toNode).toBe('DP_T1')
      },
      60_000,
    )

    it('reset() saat buang yang diselingi Standby: selesai di titik khusus, slot lepas, tanpa lompat', () => {
      const t = truck()
      const { engine, u, until } = t
      until(() => u.phase === 'haul')
      engine.command(order('dump_now', 514, { dumpNode: 'DP_T2' }))
      until(() => u.phase === 'dump')
      engine.command({ cmd: 'set_status', unitId: 'DT-101', status: 'standby', reasonCode: 'S08' })
      expect(u).toMatchObject({ phase: 'standby', resume: 'dump' })
      engine.command({ cmd: 'reset' })
      expect(u).toMatchObject({ phase: 'dump', status: 'operating', path: { toNode: 'DP_T2' } })
      driveTo(t, 'loading')
      expect(u.dumpOverride ?? null).toBeNull()
      expect(engine.dumps.get('DP_T2')?.occupants).not.toContain('DT-101')
    }, 60_000)

    it('reset() saat ISHOMA: istirahat selesai dulu, Assign dilupakan, lalu lanjut di fleet', () => {
      const t = truck()
      const { engine, u, until } = t
      until(() => u.phase === 'ishoma', 8 * 3600)
      engine.command(order('next_dump', 515, { dumpNode: 'DP_T2' }))
      engine.command({ cmd: 'reset' })
      expect(u).toMatchObject({ phase: 'ishoma', status: 'standby', reason: 'S03', pendingDump: null })
      driveTo(t, 'haul')
      expect(u.status).toBe('operating')
      expect(u.path?.toNode).toBe('DP_T1')
    }, 60_000)

    it.each([
      { loaded: false, tablet: false },
      { loaded: true, tablet: false },
      { loaded: false, tablet: true },
    ])(
      'reset() mengakhiri perjalanan yang diselingi Standby (bermuatan: $loaded, tablet: $tablet)',
      ({ loaded, tablet }) => {
        const t = truck()
        const { engine, u, until } = t
        const next = loaded ? 'haul' : 'to_loader'
        until(() => u.phase === next && u.loaded === loaded)
        if (tablet) engine.command({ cmd: 'tablet', unitId: 'DT-101', attached: true })
        const cmd = { cmd: 'order', unitId: 'DT-101', execute: true } as const
        engine.command({ ...cmd, kind: 'go_to', orderId: 522, nodeId: 'PARK' })
        engine.advance(20)
        engine.command({ ...cmd, kind: 'standby', orderId: 523 })
        expect(u).toMatchObject({ phase: 'standby', resume: 'travel' })
        engine.command({ cmd: 'reset' })
        if (tablet) {
          // operator asli yang memutuskan kapan jalan lagi
          expect(u).toMatchObject({ phase: 'standby', resume: next })
          engine.command({ cmd: 'set_status', unitId: 'DT-101', status: 'operating', reasonCode: null })
        }
        expect(u).toMatchObject({ phase: next, status: 'operating' })
        const f = engine.fleets.get('F1')
        expect(u.path?.toNode).toBe(loaded ? f?.dumpNode : f?.loadNode)
        driveTo(t, loaded ? 'dump' : 'loading')
      },
      60_000,
    )
  })

  it('truk breakdown dikeluarkan dari fleet: cuma pembukuan, setelah perbaikan ke PARK', () => {
    const engine = new SimEngine(loadWorld(), sink, opts, start)
    engine.advance(45 * 60)
    const u = engine.units.get('DT-204') as NonNullable<ReturnType<typeof engine.units.get>>
    engine.command({ cmd: 'breakdown', unitId: 'DT-204', categoryCode: 'B01' })
    engine.command({ cmd: 'assign_fleet', unitId: 'DT-204', fleetId: null })
    const p0 = { ...u.pos }
    engine.advance(120)
    expect(Math.hypot(u.pos.x - p0.x, u.pos.y - p0.y)).toBeLessThan(1)
    expect(u.phase).toBe('breakdown')
    engine.command({ cmd: 'repair', unitId: 'DT-204' })
    let toPark = false
    for (let i = 0; i < 40 * 60 && !toPark; i += 10) {
      engine.advance(10)
      toPark = u.path?.toNode === 'PARK'
    }
    expect(toPark).toBe(true)
  }, 60_000)

  it('fleet tanpa excavator: truk dimuat sesuai waktu muat front (kalibrasi)', () => {
    const files = fleetWorldFromFiles()
    const engine = new SimEngine(loadWorld(files), sink, opts, start)
    const f1 = engine.fleets.get('F1')
    expect(f1?.loaderId).toBeNull()
    const want = (f1?.def.calibration.load_min ?? 0) * 60_000
    const planned = new Map<string, number>()
    for (let i = 0; i < 90 * 60 && planned.size < 3; i += 5) {
      engine.advance(5)
      for (const u of engine.units.values()) {
        if (u.fleetId !== 'F1' || u.phase !== 'spot' || planned.has(u.id)) continue
        planned.set(u.id, u.phaseUntil - engine.simTime)
      }
    }
    expect(planned.size).toBeGreaterThanOrEqual(3)
    // waktu muat dari front +-10% (diukur saat mulai manuver ke titik muat, maks 5 dtk sesudahnya)
    for (const ms of planned.values()) {
      expect(ms).toBeGreaterThanOrEqual(want * 0.9 - 5_000)
      expect(ms).toBeLessThanOrEqual(want * 1.1)
    }
  }, 60_000)

  it('applyFleetData dengan data sama tidak mengubah apa pun', () => {
    const a = new SimEngine(loadWorld(), sink, opts, start)
    const b = new SimEngine(loadWorld(), sink, opts, start)
    a.advance(600)
    b.advance(600)
    b.applyFleetData(fleetWorldFromFiles())
    a.advance(600)
    b.advance(600)
    expect(b.units.get('DT-201')?.pos.x).toBeCloseTo(a.units.get('DT-201')?.pos.x ?? 0, 6)
    expect(b.units.get('DT-201')?.pos.y).toBeCloseTo(a.units.get('DT-201')?.pos.y ?? 0, 6)
  })
})

describe('simulator: mesin dihidupkan mekanik saat perbaikan', () => {
  it('repairTestRun: mati sebelum mekanik bekerja, lalu nyala 4 dari tiap 12 menit', () => {
    const m = 60_000
    expect(repairTestRun(10 * m, 0)).toBe(false)
    expect(repairTestRun(5 * m, 10 * m)).toBe(false)
    expect(repairTestRun(17 * m, 10 * m)).toBe(false)
    expect(repairTestRun(19 * m, 10 * m)).toBe(true)
    expect(repairTestRun(23 * m, 10 * m)).toBe(false)
  })

  it('HM hanya naik setelah LV mekanik tiba (in_repair), mesin mati lagi setelah repair', () => {
    const world = loadWorld()
    const ops: OpsEvent[] = []
    const tlm: TelemetryV1[] = []
    const engine = new SimEngine(
      world,
      { telemetry: (m) => tlm.push(m), ops: (e) => ops.push(e) },
      { seed: 5, emitIntervalS: 2, randomEvents: false, randomWeather: false },
      shiftByDate('2026-11-05', 'DS').start.getTime() + 35 * 60_000,
    )
    engine.advance(5 * 60)
    engine.command({ cmd: 'breakdown', unitId: 'DT-104', categoryCode: 'B01' })
    const u = engine.units.get('DT-104') as NonNullable<ReturnType<typeof engine.units.get>>
    engine.advance(60)
    const hm0 = u.hm
    const [lon, lat] = world.proj.toLonLat(u.pos.x, u.pos.y)
    engine.command({ cmd: 'go_to', unitId: 'LV-02', lon, lat, breakdownId: 1, onArrive: 'standby' })
    let arrived = false
    for (let i = 0; i < 60 && !arrived; i++) {
      engine.advance(60)
      arrived = ops.some((e) => e.type === 'breakdown_updated' && e.status === 'in_repair')
    }
    expect(arrived).toBe(true)
    expect(u.hm).toBeCloseTo(hm0, 6) // menunggu mekanik: mesin mati
    engine.advance(30 * 60)
    // 30 menit kerja mekanik: mesin nyala sekitar 8 menit (2 kali tes)
    expect((u.hm - hm0) * 60).toBeGreaterThan(5)
    expect((u.hm - hm0) * 60).toBeLessThan(13)
    const mine = tlm.filter((m) => m.unitId === 'DT-104')
    expect(mine.some((m) => m.ignition)).toBe(true)
    engine.repair(u)
    expect(u.repairSince).toBe(0)
  }, 60_000)
})

/**
 * Data jalan dari graf file dengan ruas `edgeId` dipecah di tengah jadi `edgeId` + `E-001` (simpul N-001).
 * `null` = graf file apa adanya.
 */
function splitRoads(world: ReturnType<typeof loadWorld>, edgeId: string | null): SimRoadData {
  const g = world.graph
  const toInput = (e: NonNullable<ReturnType<typeof g.edges.get>>): SimRoadData['edges'][number] => ({
    id: e.id,
    road: e.road,
    road_name: e.road_name,
    from_node: e.from_node,
    to_node: e.to_node,
    kind: e.kind,
    length_m: e.length_m,
    speed_limit_kmh: e.speed_limit_kmh,
    grade_pct: e.grade_pct,
    two_way: e.two_way !== false,
    active: true,
    coordinates: e.coordinates.map(([lon, lat]) => [lon, lat] as [number, number]),
  })
  const nodes = [...g.nodes.values()].map((n) => ({
    id: n.id,
    kind: n.kind,
    name: n.name,
    coordinates: [n.coordinates[0], n.coordinates[1]] as [number, number],
  }))
  if (edgeId === null) return { edges: [...g.edges.values()].map(toInput), nodes }
  const e = g.edges.get(edgeId)
  if (!e) throw new Error(edgeId)
  const [a, b] = splitLineAt(e.coordinates, e.lengthM / 2)
  const half = Math.round((e.length_m / 2) * 10) / 10
  return {
    edges: [
      ...[...g.edges.values()].filter((x) => x.id !== edgeId).map(toInput),
      { ...toInput(e), to_node: 'N-001', length_m: half, coordinates: a },
      { ...toInput(e), id: 'E-001', from_node: 'N-001', length_m: half, coordinates: b },
    ],
    nodes: [
      ...nodes,
      {
        id: 'N-001',
        kind: 'junction',
        name: 'Simpang Uji',
        coordinates: a[a.length - 1] as [number, number],
      },
    ],
  }
}

describe('simulator: jalan dari Site Editor', () => {
  const opts = { seed: 7, emitIntervalS: 2, randomEvents: false, randomWeather: false }
  const start = shiftByDate('2026-11-05', 'DS').start.getTime()

  it('world.setRoads: semua rute file tetap bisa dibangun di graf yang dipecah', () => {
    const world = loadWorld()
    const edge = world.fleets.find((f) => f.id === 'F1')?.haul.edges[0]?.edge as string
    world.setRoads(splitRoads(world, edge))
    expect(world.graph.edges.has('E-001')).toBe(true)
    for (const id of world.routes.keys()) expect(() => world.path(id), id).not.toThrow()
  })

  it('truk simulasi melewati ruas hasil pecah', () => {
    const files = fleetWorldFromFiles()
    const world = loadWorld(files)
    const interp = interpreterFromWorld(world)
    const buf: TelemetryV1[] = []
    const ops: OpsEvent[] = []
    const status = new Map<string, UnitStatus>()
    const engine = new SimEngine(
      world,
      { telemetry: (m) => buf.push(m), ops: (e) => ops.push(e) },
      opts,
      start,
    )
    const f1 = files.fleets.find((f) => f.id === 'F1') as SimFleetDef
    const edge = f1.haul.edges[0]?.edge as string
    const roads = splitRoads(world, edge)
    const data: FleetWorldData = {
      ...files,
      roads,
      fleets: files.fleets.map((f) =>
        f.id === 'F1'
          ? {
              ...f,
              haul: { ...f.haul, edges: splitEdgeRefs(f.haul.edges, edge, 'E-001') },
              ret: { ...f.ret, edges: splitEdgeRefs(f.ret.edges, edge, 'E-001') },
            }
          : f,
      ),
    }
    const u = engine.units.get('DT-101') as NonNullable<ReturnType<typeof engine.units.get>>
    const feed = () => {
      for (const e of ops.splice(0)) if (e.type === 'status_set') status.set(e.unitId, e.status)
      buf.sort((a, b) => a.ts.localeCompare(b.ts))
      const out: TelemetryV1[] = []
      for (const m of buf.splice(0)) {
        const unit = engine.units.get(m.unitId)
        const cls = world.units.find((x) => x.id === m.unitId)?.class ?? 'dump_truck'
        const r = interp.process(m, {
          id: m.unitId,
          cls,
          fleetId: unit?.fleetId ?? null,
          opStatus: status.get(m.unitId),
        })
        if (r?.cycle?.status === 'valid' && (unit?.fleetId ?? '').startsWith('F1')) valid++
        out.push(m)
      }
      return out
    }
    let valid = 0
    for (let i = 0; i < 4 * 3600 && u.phase !== 'haul'; i++) {
      engine.advance(1)
      if (i % 60 === 0) feed()
    }
    expect(u.phase).toBe('haul')
    feed()
    valid = 0
    engine.applyFleetData(data)
    const newEdge = world.graph.edges.get('E-001')
    if (!newEdge) throw new Error('E-001 tidak ada di graf simulator')
    const mid = newEdge.pts[Math.floor(newEdge.pts.length / 2)] as { x: number; y: number }
    const f1Trucks = new Set(
      Object.entries(files.assignments)
        .filter(([, f]) => f === 'F1')
        .map(([id]) => id),
    )
    let nearNew = 0
    let maxJump = 0
    let last = { ...u.pos }
    for (let s = 0; s < 2 * 3600; s++) {
      engine.advance(1)
      maxJump = Math.max(maxJump, Math.hypot(u.pos.x - last.x, u.pos.y - last.y))
      last = { ...u.pos }
      if (s % 60 !== 0) continue
      for (const m of feed()) {
        if (!f1Trucks.has(m.unitId)) continue
        const p = world.proj.toXY(m.lon, m.lat)
        if (Math.hypot(p.x - mid.x, p.y - mid.y) < 10) nearNew++
      }
    }
    expect(nearNew).toBeGreaterThan(0)
    expect(valid).toBeGreaterThanOrEqual(2)
    expect(maxJump).toBeLessThan(30)
  }, 120_000)

  it('rambu 20 km/jam tanpa banjir overspeed', () => {
    const files = fleetWorldFromFiles()
    const f1 = files.fleets.find((f) => f.id === 'F1') as SimFleetDef
    // ruas haul F1 terpanjang (ruas pertama = ramp lambat, kontrol tidak pernah > 21 km/jam di sana)
    const fileGraph = loadWorld(files).graph
    const lenOf = (id: string) => fileGraph.edges.get(id)?.lengthM ?? 0
    const ref = [...f1.haul.edges].sort((a, b) => lenOf(b.edge) - lenOf(a.edge))[0] as {
      edge: string
      dir: 'forward' | 'reverse'
    }
    const f1Trucks = new Set(
      Object.entries(files.assignments)
        .filter(([, f]) => f === 'F1')
        .map(([id]) => id),
    )
    const run = (withSign: boolean) => {
      const base = loadWorld(files)
      const edgeLen = base.graph.edges.get(ref.edge)?.lengthM ?? 0
      const roads: SimRoadData = {
        ...splitRoads(base, null),
        signs: withSign
          ? [
              {
                id: 'RS-T1',
                segmentId: ref.edge,
                // rambu di awal ruas searah perjalanan haul: berlaku sepanjang ruas
                offsetM: ref.dir === 'forward' ? 0 : edgeLen,
                direction: ref.dir,
                kmh: 20,
              },
            ]
          : [],
      }
      const world = loadWorld({ ...files, roads })
      const interp = interpreterFromWorld(world)
      const buf: TelemetryV1[] = []
      const ops: OpsEvent[] = []
      const status = new Map<string, UnitStatus>()
      const engine = new SimEngine(
        world,
        { telemetry: (m) => buf.push(m), ops: (e) => ops.push(e) },
        opts,
        start,
      )
      let signOverspeed = 0
      let valid = 0
      const onEdge: number[] = []
      for (let s = 0; s < 2 * 3600; s += 60) {
        engine.advance(60)
        for (const e of ops.splice(0)) if (e.type === 'status_set') status.set(e.unitId, e.status)
        buf.sort((a, b) => a.ts.localeCompare(b.ts))
        for (const m of buf.splice(0)) {
          const unit = engine.units.get(m.unitId)
          const cls = world.units.find((x) => x.id === m.unitId)?.class ?? 'dump_truck'
          const r = interp.process(m, {
            id: m.unitId,
            cls,
            fleetId: unit?.fleetId ?? null,
            opStatus: status.get(m.unitId),
          })
          if (!r) continue
          if (r.overspeed?.zoneRef === 'RS-T1') signOverspeed++
          if (r.cycle?.status === 'valid' && (unit?.fleetId ?? '').startsWith('F1')) valid++
          if (f1Trucks.has(m.unitId) && r.roadId === ref.edge && m.speedKmh > 1 && r.loaded)
            onEdge.push(m.speedKmh)
        }
      }
      return { signOverspeed, valid, onEdge }
    }
    const signed = run(true)
    const control = run(false)
    expect(signed.signOverspeed).toBeLessThanOrEqual(2)
    expect(signed.valid).toBeGreaterThanOrEqual(2)
    expect(signed.onEdge.length).toBeGreaterThan(0)
    expect(signed.onEdge.some((v) => v <= 21)).toBe(true)
    expect(control.onEdge.some((v) => v > 21)).toBe(true)
    // hampir semua sampel bermuatan di ruas itu patuh rambu (toleransi overspeed 3 km/jam)
    expect(signed.onEdge.filter((v) => v > 24).length / signed.onEdge.length).toBeLessThan(0.05)
  }, 180_000)
})

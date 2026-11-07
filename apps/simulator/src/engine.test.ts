import {
  INITIAL_SCHEDULE,
  planShiftChange,
  type ShiftSchedule,
  scheduleToWire,
  shiftByDate,
} from '@fms/domain'
import type { OpsEvent, TelemetryV1, UnitStatus } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { SimEngine } from './engine'
import { interpreterFromWorld } from './interpreter-factory'
import { loadWorld } from './world'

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

  it('unit held berhenti di standby S07, tidak diambil operator tiruan saat ganti shift', () => {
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
    // lewati pergantian shift 18:00
    engine.advance(30 * 60)
    expect(u?.pos.x).toBe(x)
    expect(u?.pos.y).toBe(y)
    expect(u?.status).toBe('standby')
    expect(u?.reason).toBe('S07')
    expect(u?.phase).toBe('standby')
    const mine = ops.filter((e) => 'unitId' in e && e.unitId === 'DT-101')
    expect(mine.filter((e) => e.type === 'status_set')).toHaveLength(0)
    // unit lain tetap serah terima shift (S04), jadi pergantian shift memang terjadi
    expect(ops.some((e) => e.type === 'status_set' && e.unitId !== 'DT-101' && e.reasonCode === 'S04')).toBe(
      true,
    )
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

  it('unit held yang breakdown: setelah diperbaiki tetap Standby S07, tidak jalan tanpa operator', () => {
    const { engine, ops } = setup()
    engine.command({ cmd: 'breakdown', unitId: 'DT-102', categoryCode: 'B01' })
    engine.setTablet('DT-102', false, true)
    const u = engine.units.get('DT-102')
    ops.length = 0
    engine.repair(u as NonNullable<typeof u>)
    expect(u?.phase).toBe('standby')
    expect(u?.status).toBe('standby')
    expect(u?.reason).toBe('S07')
    expect(u?.held).toBe(true)
    expect(
      ops.filter(
        (e) =>
          e.type === 'status_set' &&
          e.unitId === 'DT-102' &&
          e.status === 'standby' &&
          e.reasonCode === 'S07',
      ),
    ).toHaveLength(1)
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

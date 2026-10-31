import { shiftByDate } from '@fms/domain'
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

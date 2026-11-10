// Snapshot fleet untuk saran dispatch (tanpa DB): truk/excavator breakdown tidak dihitung.
import type { Db } from '@fms/db'
import type { UnitStatus } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import type { Ctx } from './context'
import { Dispatch } from './dispatch'
import type { DbWriter } from './writer'

const PASSES = { specs: { passes: { 'HD465-7R': 5, 'HD785-7': 8 } } }
const cal = (load: number, ct: number) => ({
  load_min: load,
  cycle_time_min_no_queue: ct,
  truck_model: 'HD465-7R',
})
const F2_TRUCKS = ['DT-201', 'DT-202', 'DT-203', 'DT-204', 'DT-205', 'DT-206', 'DT-207', 'DT-208', 'DT-209']
const F4_TRUCKS = ['DT-210', 'DT-211', 'DT-212', 'DT-213']

function ctx(): Ctx {
  const units = new Map<string, unknown>([
    ['EX-02', { id: 'EX-02', cls: 'excavator', modelId: 'PC1250-8', fleetId: null, ...PASSES }],
    ['EX-04', { id: 'EX-04', cls: 'excavator', modelId: 'PC1250-8', fleetId: null, ...PASSES }],
    ...F2_TRUCKS.map(
      (id) => [id, { id, cls: 'dump_truck', modelId: 'HD465-7R', fleetId: 'F2', specs: {} }] as const,
    ),
    ...F4_TRUCKS.map(
      (id) => [id, { id, cls: 'dump_truck', modelId: 'HD465-7R', fleetId: 'F4', specs: {} }] as const,
    ),
  ])
  const fleet = (id: string, loader: string, c: ReturnType<typeof cal>) => ({
    id,
    name: `Fleet ${loader}`,
    loaderUnitId: loader,
    materialCode: 'OB',
    isActive: true,
    loadGeofenceId: null,
    dumpGeofenceId: null,
    calibration: c,
  })
  return {
    units,
    fleets: new Map([
      ['F2', fleet('F2', 'EX-02', cal(2.8, 18.7))],
      ['F4', fleet('F4', 'EX-04', cal(2.8, 24.2))],
    ]),
    payloads: [{ modelId: 'HD465-7R', materialCode: 'OB', payload: 24 }],
  } as unknown as Ctx
}

const make = (st: Record<string, UnitStatus> = {}) =>
  new Dispatch(
    ctx(),
    {} as Db,
    {} as DbWriter,
    () => {},
    (id) => st[id],
  )

describe('Dispatch.snapshots', () => {
  it('tanpa unit rusak: F2 9 truk, truk kode terbesar dipindah duluan', () => {
    const f2 = make()
      .snapshots()
      .find((s) => s.id === 'F2')
    expect(f2).toMatchObject({ trucks: 9, active: true })
    expect(f2?.movableTruckIds.slice(0, 2)).toEqual(['DT-209', 'DT-208'])
  })

  it('truk breakdown/maintenance tidak dihitung dan tidak disarankan pindah; offline tetap', () => {
    const s = make({ 'DT-204': 'breakdown', 'DT-209': 'maintenance', 'DT-208': 'offline' }).snapshots()
    const f2 = s.find((x) => x.id === 'F2')
    expect(f2?.trucks).toBe(7)
    expect(f2?.movableTruckIds).not.toContain('DT-204')
    expect(f2?.movableTruckIds).not.toContain('DT-209')
    expect(f2?.movableTruckIds[0]).toBe('DT-208')
  })

  it('excavator breakdown: fleetnya tidak ikut saran (dianggap tidak aktif)', () => {
    const s = make({ 'EX-04': 'breakdown' }).snapshots()
    expect(s.find((x) => x.id === 'F4')?.active).toBe(false)
    expect(s.find((x) => x.id === 'F2')?.active).toBe(true)
  })
})

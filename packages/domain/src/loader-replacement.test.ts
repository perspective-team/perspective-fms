import type { FleetCalibration } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import {
  type LoaderOption,
  type LoaderTarget,
  loaderSwapBase,
  loaderSwapCalibration,
  planLoaderReplacement,
} from './loader-replacement'

// Kalibrasi F2 di data/master/fleets.json
const CAL_F2: FleetCalibration = {
  truck_model: 'HD465-7R',
  trucks: 9,
  passes_per_truck: 5,
  haul_km: 2.34,
  load_min: 2.8,
  haul_loaded_min: 8.2,
  dump_min: 1.2,
  return_empty_min: 6.5,
  cycle_time_min_no_queue: 18.7,
  match_factor: 1.36,
  queue_min_per_cycle_est: 6.8,
  loader_hang_min_per_truck_cycle_est: 0,
  productivity_per_hour: 422,
  unit: 'BCM',
  per_shift_est: 4010,
  ritase_per_truck_per_shift: 18.6,
  fuel_ratio_est: 0.92,
  note: 'seed',
}

const F2: LoaderTarget = {
  id: 'F2',
  name: 'Fleet EX-02',
  loaderUnitId: 'EX-02',
  truckModels: ['HD465-7R'],
  calibration: CAL_F2,
  workingTrucks: 8,
}

const PC850 = { 'HD465-7R': 6, 'FMX440-8x4': 8 }
const PC1250 = { 'HD465-7R': 5, 'HD785-7': 8 }
const opt = (unitId: string, over: Partial<LoaderOption> = {}): LoaderOption => ({
  unitId,
  modelId: 'PC850-8',
  passes: PC850,
  cycleS: 26,
  status: 'standby',
  location: null,
  fleet: null,
  ...over,
})

describe('loaderSwapBase', () => {
  it('waktu muat dari passes + cycle excavator baru, sisa siklus (angkut, buang, kembali) tetap', () => {
    const b = loaderSwapBase(CAL_F2, { passes: 6, loaderCycleS: 26 })
    expect(b.loadMin).toBeCloseTo((6 * 26 + 35) / 60, 6)
    expect(b.cycleMinNoQueue).toBeCloseTo(18.7 - 2.8 + (6 * 26 + 35) / 60, 6)
    expect(b.haulKm).toBe(2.34)
  })
})

describe('loaderSwapCalibration', () => {
  it('kalibrasi baru: rute sama, waktu muat/CT/MF baru', () => {
    const c = loaderSwapCalibration(
      CAL_F2,
      { passes: 6, loaderCycleS: 26 },
      { trucks: 9, payload: 24, truckWorkingLph: 52, loaderWorkingLph: 48, note: 'ganti' },
    )
    expect(c).toMatchObject({
      truck_model: 'HD465-7R',
      passes_per_truck: 6,
      haul_km: 2.34,
      haul_loaded_min: 8.2,
      dump_min: 1.2,
      return_empty_min: 6.5,
      load_min: 3.2,
      cycle_time_min_no_queue: 19.1,
      match_factor: 1.5,
      unit: 'BCM',
      note: 'ganti',
    })
  })
})

describe('planLoaderReplacement', () => {
  const plan = planLoaderReplacement({
    target: F2,
    options: [
      opt('EX-02', { status: 'breakdown', modelId: 'PC1250-8', passes: PC1250 }),
      opt('EX-01', { modelId: 'PC2000-8', passes: { 'HD785-7': 5 }, cycleS: 30, status: 'operating' }),
      opt('EX-04', {
        modelId: 'PC1250-8',
        passes: PC1250,
        cycleS: 27,
        status: 'operating',
        fleet: { id: 'F4', name: 'Fleet EX-04', truckIds: ['DT-210', 'DT-211', 'DT-212', 'DT-213'] },
      }),
      opt('EX-03', {
        status: 'operating',
        fleet: { id: 'F3', name: 'Fleet EX-03', truckIds: ['DT-301', 'DT-302'] },
      }),
      opt('EX-05'),
      opt('EX-06', { status: 'maintenance' }),
      opt('EX-07', { status: 'offline' }),
    ],
  })

  it('excavator rusak sendiri tidak ikut; bebas dulu, lalu fleet lain urut truk paling sedikit', () => {
    expect(plan.candidates.map((c) => c.unitId)).toEqual(['EX-05', 'EX-03', 'EX-04'])
    expect(plan.candidates[0]).toMatchObject({ group: 'idle', source: null })
    expect(plan.candidates[1]).toMatchObject({
      group: 'other_fleet',
      source: { fleetId: 'F3', fleetName: 'Fleet EX-03', trucks: 2 },
    })
  })

  it('MF sesudah ganti memakai waktu muat excavator baru dan truk yang kerja', () => {
    const ex05 = plan.candidates.find((c) => c.unitId === 'EX-05')
    const load = (6 * 26 + 35) / 60
    expect(ex05?.loadMinAfter).toBeCloseTo(load, 6)
    expect(ex05?.targetMfAfter).toBeCloseTo((8 * load) / (18.7 - 2.8 + load), 6)
    expect(plan.context).toEqual({ trucks: 8 })
  })

  it('tidak bisa dipakai: model truk tidak bisa dimuat, maintenance, offline', () => {
    expect(plan.unavailable).toEqual([
      { unitId: 'EX-01', modelId: 'PC2000-8', reason: 'model_incompatible' },
      { unitId: 'EX-06', modelId: 'PC850-8', reason: 'maintenance' },
      { unitId: 'EX-07', modelId: 'PC850-8', reason: 'offline' },
    ])
  })

  it('fleet truk campur: excavator harus bisa memuat semua modelnya', () => {
    const p = planLoaderReplacement({
      target: { ...F2, truckModels: ['HD465-7R', 'HD785-7'] },
      options: [opt('EX-05'), opt('EX-04', { modelId: 'PC1250-8', passes: PC1250, cycleS: 27 })],
    })
    expect(p.candidates.map((c) => c.unitId)).toEqual(['EX-04'])
    expect(p.unavailable).toEqual([{ unitId: 'EX-05', modelId: 'PC850-8', reason: 'model_incompatible' }])
  })
})

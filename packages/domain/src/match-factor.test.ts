import { describe, expect, it } from 'vitest'
import {
  classifyMatchFactor,
  type FleetSnapshot,
  matchFactor,
  productivityPerHour,
  queueMinPerCycle,
  splitWorkingTrucks,
  suggestRebalance,
} from './match-factor'

// Angka kalibrasi data/master/fleets.json
const F1 = { trucks: 7, loadMin: 3.1, cycleMinNoQueue: 23.2, payload: 40 }
const F2 = { trucks: 9, loadMin: 2.8, cycleMinNoQueue: 18.7, payload: 24 }
const F3 = { trucks: 4, loadMin: 4.0, cycleMinNoQueue: 28.6, payload: 30 }
const F4 = { trucks: 4, loadMin: 2.8, cycleMinNoQueue: 24.2, payload: 24 }

describe('match factor & produktivitas', () => {
  it('MF sesuai kalibrasi', () => {
    expect(matchFactor(F1)).toBeCloseTo(0.93, 1)
    expect(matchFactor(F2)).toBeCloseTo(1.35, 1)
    expect(matchFactor(F3)).toBeCloseTo(0.56, 1)
    expect(matchFactor(F4)).toBeCloseTo(0.46, 1)
    expect(matchFactor({ ...F4, trucks: 0 })).toBe(0)
  })

  it('produktivitas per jam (JOB_EFF 0,83)', () => {
    expect(productivityPerHour(F1)).toBeCloseTo(601, -1)
    expect(productivityPerHour(F3)).toBeCloseTo(209, -1)
    expect(productivityPerHour(F4)).toBeCloseTo(197, -1)
    // F2 dibatasi excavator
    expect(productivityPerHour(F2)).toBeCloseTo((60 / 2.8) * 24 * 0.83, 5)
  })

  it('antri per rit saat kelebihan truk', () => {
    expect(queueMinPerCycle(F2)).toBeCloseTo(6.5, 1)
    expect(queueMinPerCycle(F1)).toBe(0)
  })

  it('klasifikasi pita', () => {
    expect(classifyMatchFactor(1.36)).toBe('over')
    expect(classifyMatchFactor(0.47)).toBe('under')
    expect(classifyMatchFactor(1.0)).toBe('balanced')
    expect(classifyMatchFactor(0)).toBe('idle')
  })
})

describe('saran dispatch (SCN-05)', () => {
  const base = { active: true, material: 'OB', loaders: 1 }
  const fleets: FleetSnapshot[] = [
    { ...base, ...F1, id: 'F1', truckModel: 'HD785-7', acceptsTruckModels: ['HD785-7'], movableTruckIds: [] },
    {
      ...base,
      ...F2,
      id: 'F2',
      truckModel: 'HD465-7R',
      acceptsTruckModels: ['HD465-7R', 'HD785-7'],
      movableTruckIds: ['DT-208', 'DT-209', 'DT-207'],
    },
    {
      ...base,
      ...F3,
      id: 'F3',
      material: 'COAL',
      truckModel: 'FMX440-8x4',
      acceptsTruckModels: ['FMX440-8x4', 'HD465-7R'],
      movableTruckIds: [],
    },
    {
      ...base,
      ...F4,
      id: 'F4',
      truckModel: 'HD465-7R',
      acceptsTruckModels: ['HD465-7R', 'HD785-7'],
      movableTruckIds: [],
    },
  ]

  it('pindahkan DT-208 & DT-209 dari F2 ke F4, naik ~99 BCM/jam', () => {
    const s = suggestRebalance(fleets)
    expect(s).not.toBeNull()
    expect(s?.fromFleetId).toBe('F2')
    expect(s?.toFleetId).toBe('F4')
    expect(s?.unitIds).toEqual(['DT-208', 'DT-209'])
    expect(s?.after.from.mf).toBeCloseTo(1.05, 1)
    expect(s?.after.to.mf).toBeCloseTo(0.7, 1)
    expect(s?.gainPerHour).toBeCloseTo(99, -1)
  })

  it('tidak ada saran kalau semua seimbang', () => {
    const balanced = fleets.map((f) => ({ ...f, trucks: Math.round(f.cycleMinNoQueue / f.loadMin) }))
    expect(suggestRebalance(balanced)).toBeNull()
  })

  it('material beda tidak dipasangkan', () => {
    const onlyCoalUnder = fleets.filter((f) => f.id !== 'F4')
    expect(suggestRebalance(onlyCoalUnder)).toBeNull()
  })

  it('DT-204 masih breakdown (setelah SCN-01): F2 dihitung 8 truk, cuma DT-209 yang dipindah, +49 BCM/jam', () => {
    const f2 = splitWorkingTrucks(
      ['DT-201', 'DT-202', 'DT-203', 'DT-204', 'DT-205', 'DT-206', 'DT-207', 'DT-208', 'DT-209'],
      (id) => (id === 'DT-204' ? 'breakdown' : 'operating'),
    )
    const withBroken = fleets.map((f) =>
      f.id === 'F2' ? { ...f, trucks: f2.working.length, movableTruckIds: [...f2.working].reverse() } : f,
    )
    const s = suggestRebalance(withBroken)
    expect(s?.unitIds).toEqual(['DT-209'])
    expect(s?.before.from.mf).toBeCloseTo(1.2, 2)
    expect(s?.before.from.queueMin).toBeCloseTo(3.7, 1)
    expect(s?.after.from.mf).toBeCloseTo(1.05, 2)
    expect(s?.after.from.queueMin).toBeCloseTo(0.9, 1)
    expect(s?.after.to.mf).toBeCloseTo(0.58, 2)
    expect(s?.gainPerHour).toBeCloseTo(49.4, 1)
  })
})

describe('splitWorkingTrucks', () => {
  const st = {
    a: 'operating',
    b: 'breakdown',
    c: 'maintenance',
    d: 'offline',
    e: 'delay',
    f: 'standby',
  } as const
  it('breakdown dan maintenance keluar, offline/delay/standby/tanpa data tetap dihitung, urutan dipertahankan', () => {
    expect(
      splitWorkingTrucks(['f', 'b', 'a', 'c', 'd', 'e', 'x'], (id) => st[id as keyof typeof st]),
    ).toEqual({ working: ['f', 'a', 'd', 'e', 'x'], out: ['b', 'c'] })
  })
})

import { describe, expect, it } from 'vitest'
import { planReplacement, type ReplacementFleet, type ReplacementTruck } from './replacement'

const ids = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`)

const F2: ReplacementFleet = {
  id: 'F2',
  name: 'Fleet EX-02',
  isActive: true,
  loaderUnitId: 'EX-02',
  loaderPasses: { 'HD465-7R': 5, 'HD785-7': 8, 'HD-FAKE': 6 },
  materialCode: 'OB',
  loadMin: 2.8,
  cycleMinNoQueue: 18.7,
  truckIds: ids('DT-', 201, 209),
}
const F1: ReplacementFleet = {
  id: 'F1',
  name: 'Fleet EX-01',
  isActive: true,
  loaderUnitId: 'EX-01',
  loaderPasses: { 'HD785-7': 5 },
  materialCode: 'OB',
  loadMin: 3.1,
  cycleMinNoQueue: 23.2,
  truckIds: ids('DT-', 101, 107),
}
const F3: ReplacementFleet = {
  id: 'F3',
  name: 'Fleet EX-03',
  isActive: true,
  loaderUnitId: 'EX-03',
  loaderPasses: { 'FMX440-8x4': 8, 'HD465-7R': 6 },
  materialCode: 'COAL',
  loadMin: 4,
  cycleMinNoQueue: 28.6,
  truckIds: ids('DT-', 301, 304),
}
const F4: ReplacementFleet = {
  id: 'F4',
  name: 'Fleet EX-04',
  isActive: true,
  loaderUnitId: 'EX-04',
  loaderPasses: { 'HD465-7R': 5, 'HD785-7': 8 },
  materialCode: 'OB',
  loadMin: 2.8,
  cycleMinNoQueue: 24.2,
  truckIds: ids('DT-', 210, 213),
}

const PAY: Record<string, Record<string, number>> = {
  'HD785-7': { OB: 40 },
  'HD465-7R': { OB: 24 },
  'FMX440-8x4': { COAL: 30 },
  'HD-FAKE': { COAL: 10 },
}
const t = (
  unitId: string,
  modelId: string,
  fleetId: string | null,
  etaMin: number | null,
  status: ReplacementTruck['status'] = 'operating',
): ReplacementTruck => ({
  unitId,
  modelId,
  fleetId,
  status,
  payloads: PAY[modelId] ?? {},
  etaMin,
  operatorName: null,
  location: null,
})

const TRUCKS: ReplacementTruck[] = [
  t('DT-101', 'HD785-7', 'F1', 10),
  t('DT-102', 'HD785-7', 'F1', 4),
  t('DT-103', 'HD785-7', 'F1', 6, 'breakdown'),
  t('DT-204', 'HD465-7R', 'F2', 0, 'breakdown'),
  t('DT-206', 'HD465-7R', 'F2', 1),
  t('DT-210', 'HD465-7R', 'F4', null),
  t('DT-299', 'HD465-7R', null, 5, 'standby'),
  t('DT-301', 'FMX440-8x4', 'F3', 8),
  t('DT-305', 'FMX440-8x4', null, 3, 'standby'),
  t('DT-900', 'HD-FAKE', null, 2, 'standby'),
]

describe('planReplacement', () => {
  const plan = planReplacement({
    brokenUnitId: 'DT-204',
    target: F2,
    fleets: [F1, F2, F3, F4],
    trucks: TRUCKS,
  })

  it('konteks MF tanpa truk rusak', () => {
    expect(plan.context.mfWithout).toBeCloseTo(1.198, 3)
    expect(plan.context.enough).toBe(true)
    expect(plan.context.trucksWithout).toBe(8)
  })

  it('urutan kandidat: standby dulu, lalu fleet lain urut MF asal', () => {
    expect(plan.candidates.map((c) => c.unitId)).toEqual(['DT-299', 'DT-102', 'DT-101', 'DT-210'])
    expect(plan.candidates[0]?.group).toBe('standby')
    expect(plan.candidates[0]?.source).toBeNull()
    const dt102 = plan.candidates[1]
    expect(dt102?.group).toBe('other_fleet')
    expect(dt102?.source?.fleetId).toBe('F1')
    // DT-103 (F1) breakdown: MF F1 dihitung 6 truk, bukan 7
    expect(dt102?.source?.mfBefore).toBeCloseTo(0.802, 3)
    expect(dt102?.source?.mfAfter).toBeCloseTo(0.668, 3)
    expect(dt102?.source?.short).toBe(true)
    expect(dt102?.targetMfAfter).toBeCloseTo(1.348, 3)
  })

  it('daftar tidak bisa dipakai dengan alasan', () => {
    expect(plan.unavailable).toContainEqual({
      unitId: 'DT-305',
      modelId: 'FMX440-8x4',
      reason: 'model_incompatible',
    })
    expect(plan.unavailable).toContainEqual({ unitId: 'DT-103', modelId: 'HD785-7', reason: 'breakdown' })
    expect(plan.unavailable).toContainEqual({ unitId: 'DT-900', modelId: 'HD-FAKE', reason: 'no_payload' })
    const all = [...plan.candidates.map((c) => c.unitId), ...plan.unavailable.map((u) => u.unitId)]
    expect(all).not.toContain('DT-204')
    expect(all).not.toContain('DT-206')
  })

  it('truk lain di fleet target yang breakdown/maintenance ikut tidak dihitung', () => {
    const p = planReplacement({
      brokenUnitId: 'DT-204',
      target: F2,
      fleets: [F1, F2, F3, F4],
      trucks: TRUCKS.map((x) => (x.unitId === 'DT-206' ? { ...x, status: 'maintenance' as const } : x)),
    })
    expect(p.context.trucksWithout).toBe(7)
    expect(p.context.mfWithout).toBeCloseTo((7 * 2.8) / 18.7, 3)
    expect(p.candidates[0]?.targetMfAfter).toBeCloseTo((8 * 2.8) / 18.7, 3)
  })

  it('target FMX tanpa FMX bebas: kandidat kosong', () => {
    const p = planReplacement({
      brokenUnitId: 'DT-301',
      target: F3,
      fleets: [F1, F2, F3, F4],
      trucks: TRUCKS.filter((x) => x.unitId !== 'DT-305'),
    })
    expect(p.candidates).toEqual([])
  })
})

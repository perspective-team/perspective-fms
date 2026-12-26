import type { HaulPlan } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { haulWeights, planFuelRatio, planIn, planSlots } from './haul-report'
import { INITIAL_SCHEDULE, productionDayIn } from './shift'

const plan = (month: string, productionTon: number, extra: Partial<HaulPlan> = {}): HaulPlan => ({
  group: 'internal',
  month,
  productionTon,
  reportedTon: null,
  distanceM: 28_000,
  fuelL: 31_000,
  fuelRatio: 0.07,
  ewhH: 310,
  paUnits: 82,
  uaUnits: 82,
  rainH: null,
  fogH: null,
  slipperyH: null,
  ...extra,
})
const day = productionDayIn(INITIAL_SCHEDULE, '2026-12-24')
const slots = planSlots(INITIAL_SCHEDULE, day.start, day.end, 120)

describe('plan per jam', () => {
  it('24 jam dari 06.00, jam 12.00 dan 00.00 nol, sisanya rata', () => {
    expect(slots).toHaveLength(24)
    expect(slots.flatMap((s, i) => (s.share === 0 ? [i] : []))).toEqual([6, 18])
    const p = planIn([plan('2026-12', 682_000)], 'productionTon', slots.slice(0, 1), day.start, day.end)
    // 682.000 / 31 hari / 22 jam kerja
    expect(p).toBeCloseTo(1000, 6)
  })

  it('satu hari = plan bulan / jumlah hari, satu bulan = plan bulan', () => {
    const plans = [plan('2026-12', 682_000)]
    expect(planIn(plans, 'productionTon', slots, day.start, day.end)).toBeCloseTo(22_000, 6)
    const from = productionDayIn(INITIAL_SCHEDULE, '2026-12-01').start
    const to = productionDayIn(INITIAL_SCHEDULE, '2026-12-31').end
    const month = planSlots(INITIAL_SCHEDULE, from, to, 120)
    expect(planIn(plans, 'productionTon', month, from, to)).toBeCloseTo(682_000, 4)
  })

  it('jam berjalan dihitung sebagian, rentang kosong nol', () => {
    const half = new Date(day.start.getTime() + 1_800_000)
    const plans = [plan('2026-12', 682_000)]
    expect(planIn(plans, 'productionTon', slots, day.start, half)).toBeCloseTo(500, 6)
    expect(planIn(plans, 'productionTon', slots, day.start, day.start)).toBe(0)
  })

  it('lintas bulan memakai plan bulan masing-masing; bulan tanpa plan = null', () => {
    const from = productionDayIn(INITIAL_SCHEDULE, '2026-11-30').start
    const to = productionDayIn(INITIAL_SCHEDULE, '2026-12-01').end
    const s = planSlots(INITIAL_SCHEDULE, from, to, 120)
    const both = [plan('2026-11', 30_000), plan('2026-12', 62_000)]
    expect(planIn(both, 'productionTon', s, from, to)).toBeCloseTo(3000, 6)
    expect(planIn(both.slice(1), 'productionTon', s, from, to)).toBeNull()
  })

  it('fuel ratio gabungan = total liter / total ton km', () => {
    const from = productionDayIn(INITIAL_SCHEDULE, '2026-11-30').start
    const to = productionDayIn(INITIAL_SCHEDULE, '2026-12-01').end
    const s = planSlots(INITIAL_SCHEDULE, from, to, 120)
    const plans = [
      plan('2026-11', 1, { fuelL: 30_000, fuelRatio: 0.05 }),
      plan('2026-12', 1, { fuelL: 31_000, fuelRatio: 0.1 }),
    ]
    // 1000 L / 20.000 tkm dan 1000 L / 10.000 tkm
    expect(planFuelRatio(plans, s, from, to)).toBeCloseTo(2000 / 30_000, 8)
    expect(
      planFuelRatio([plan('2026-11', 1), plan('2026-12', 1, { fuelRatio: null })], s, from, to),
    ).toBeNull()
  })
})

describe('haulWeights', () => {
  const units = [
    { unitId: 'A', group: 'external' as const },
    { unitId: 'B', group: 'internal' as const },
    { unitId: 'C', group: null },
  ]
  it('dibagi menurut jarak angkut, jumlah dua kelompok = 1', () => {
    const trips = [
      { unitId: 'A', group: 'internal' as const, distanceM: 30_000 },
      { unitId: 'A', group: 'external' as const, distanceM: 10_000 },
    ]
    expect(haulWeights('internal', trips, units).get('A')).toBe(0.75)
    expect(haulWeights('external', trips, units).get('A')).toBe(0.25)
  })
  it('tanpa ritase ikut kelompok unit; tanpa kelompok tidak masuk mana pun', () => {
    expect([...haulWeights('internal', [], units)]).toEqual([['B', 1]])
    expect([...haulWeights('external', [], units)]).toEqual([['A', 1]])
  })
})

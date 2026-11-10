import { describe, expect, it } from 'vitest'
import { hourSlotLabels, pareto, perHourSlots } from './report'

describe('pareto', () => {
  it('urut jam terbesar, kumulatif sampai 100%', () => {
    const p = pareto(
      [
        { label: 'b', hours: 1 },
        { label: 'a', hours: 3 },
      ],
      5,
      'Lainnya',
    )
    expect(p.map((x) => x.label)).toEqual(['a', 'b'])
    expect(p[0]?.cumPct).toBeCloseTo(0.75)
    expect(p[1]?.cumPct).toBe(1)
  })

  it('sisa di atas batas digabung jadi satu batang di ujung, nol dibuang', () => {
    const p = pareto(
      [
        { label: 'a', hours: 5 },
        { label: 'b', hours: 4 },
        { label: 'c', hours: 1 },
        { label: 'd', hours: 2 },
        { label: 'z', hours: 0 },
      ],
      3,
      'Lainnya',
    )
    expect(p).toEqual([
      { label: 'a', hours: 5, cumPct: 5 / 12 },
      { label: 'b', hours: 4, cumPct: 9 / 12 },
      { label: 'Lainnya', hours: 3, cumPct: 1 },
    ])
    expect(pareto([], 5, 'x')).toEqual([])
  })
})

describe('produktivitas per jam shift', () => {
  const s1 = new Date('2026-11-06T22:00:00Z') // 06.00 WITA
  const s2 = new Date('2026-11-07T22:00:00Z')
  const h = (start: Date, n: number) => new Date(start.getTime() + n * 3_600_000)

  it('label jam WITA', () => {
    expect(hourSlotLabels(s1, 3)).toEqual(['06-07', '07-08', '08-09'])
  })

  it('rata-rata per shift, jam berjalan dan yang belum datang tidak dihitung', () => {
    const rows = [
      { shiftStart: s1, slot: 0, volume: 600 },
      { shiftStart: s2, slot: 0, volume: 400 },
      { shiftStart: s1, slot: 1, volume: 500 },
      { shiftStart: s2, slot: 1, volume: 90 }, // jam ke-2 shift kedua masih berjalan
    ]
    const to = h(s2, 1.5)
    expect(perHourSlots(rows, [s1, s2], 3, to)).toEqual([500, 500, 0])
    const only2 = rows.filter((r) => r.shiftStart === s2)
    expect(perHourSlots(only2, [s2], 3, to)).toEqual([400, null, null])
  })
})

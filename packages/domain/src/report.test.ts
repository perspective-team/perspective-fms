import { describe, expect, it } from 'vitest'
import { hourSlotLabels, improvement, pareto, perHourSlots } from './report'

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
      { label: 'a', key: null, hours: 5, cumPct: 5 / 12 },
      { label: 'b', key: null, hours: 4, cumPct: 9 / 12 },
      { label: 'Lainnya', key: null, hours: 3, cumPct: 1 },
    ])
    expect(pareto([], 5, 'x')).toEqual([])
  })

  it('kunci masalah ikut, batang gabungan tanpa kunci', () => {
    const p = pareto(
      [
        { label: 'a', key: 'dc:D01', hours: 5 },
        { label: 'b', key: 'bd:B01', hours: 4 },
        { label: 'c', key: 'dc:S06', hours: 1 },
      ],
      2,
      'Lainnya',
    )
    expect(p.map((x) => x.key)).toEqual(['dc:D01', null])
  })
})

describe('peningkatan tindakan perbaikan', () => {
  it('dibandingkan per 24 jam, turun = membaik', () => {
    // sebelum: 6 jam dalam 12 jam = 12 jam/hari; sesudah: 4 jam dalam 24 jam = 4 jam/hari
    const r = improvement(6, 12, 4, 24)
    expect(r.beforePerDay).toBe(12)
    expect(r.afterPerDay).toBe(4)
    expect(r.deltaPct).toBeCloseTo(-2 / 3)
    expect(r.better).toBe(true)
  })

  it('naik = memburuk, sama = netral', () => {
    expect(improvement(1, 24, 2, 24).better).toBe(false)
    expect(improvement(1, 24, 1, 24).better).toBeNull()
  })

  it('jendela sesudah kurang dari 1 jam belum ada angka; baseline 0 tanpa persen', () => {
    expect(improvement(5, 24, 0, 0.5)).toEqual({
      beforePerDay: 5,
      afterPerDay: null,
      deltaPct: null,
      better: null,
    })
    expect(improvement(0, 24, 2, 24).deltaPct).toBeNull()
    expect(improvement(0, 24, 2, 24).better).toBe(false)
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

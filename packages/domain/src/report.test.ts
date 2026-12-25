import { describe, expect, it } from 'vitest'
import { chartSlots, daysWithHour, hourSlotLabels, improvement, pareto, perHourSlots } from './report'
import { INITIAL_SCHEDULE, productionDayIn } from './shift'
import { SA } from './shift-fixtures'

describe('chartSlots', () => {
  const H = 3_600_000
  const day = (d: string, s = INITIAL_SCHEDULE) => productionDayIn(s, d)

  it('satu hari: 24 jam dari awal hari produksi, indeks per jam', () => {
    const d = day('2026-11-03')
    const s = chartSlots(INITIAL_SCHEDULE, d.start, d.end)
    expect(s.daily).toBe(false)
    expect(s.starts).toHaveLength(24)
    expect(s.starts[0]).toEqual(d.start)
    expect(s.indexOf(0, 23)).toBe(23)
    expect(s.hours).toEqual(s.starts)
  })

  it('hari ganti jadwal 25 jam: jam terakhir punya batang sendiri walau labelnya sama', () => {
    const d = day('2026-11-07', SA)
    const s = chartSlots(SA, d.start, d.end)
    expect(s.daily).toBe(false)
    expect(s.starts).toHaveLength(25)
    expect(s.indexOf(0, 24)).toBe(24)
  })

  it('mulai shift 06:30: batang ikut awal hari, bukan jam bulat', () => {
    const half = [{ ...(INITIAL_SCHEDULE[0] as (typeof INITIAL_SCHEDULE)[number]), dsStart: '06:30' }]
    const d = day('2026-11-03', half)
    expect(chartSlots(half, d.start, d.end).starts[1]).toEqual(new Date(d.start.getTime() + H))
    expect(d.start.getUTCMinutes()).toBe(30)
  })

  it('rentang yang melewati dua hari produksi: urut, cuma jam yang tersentuh', () => {
    const d = day('2026-11-03')
    const s = chartSlots(INITIAL_SCHEDULE, new Date(d.end.getTime() - 1.5 * H), new Date(d.end.getTime() + H))
    expect(s.starts).toEqual([-2, -1, 0].map((h) => new Date(d.end.getTime() + h * H)))
    expect([s.indexOf(0, 22), s.indexOf(0, 23), s.indexOf(1, 0)]).toEqual([0, 1, 2])
  })

  it('lebih dari sehari: satu batang per hari produksi, jam untuk rata-rata tetap 24', () => {
    const s = chartSlots(INITIAL_SCHEDULE, day('2026-11-03').start, day('2026-11-05').end)
    expect(s.daily).toBe(true)
    expect(s.starts).toEqual(['2026-11-03', '2026-11-04', '2026-11-05'].map((d) => day(d).start))
    expect(s.indexOf(2, 20)).toBe(2)
    expect(s.hours).toHaveLength(24)
    expect(s.hours[0]).toEqual(day('2026-11-05').start)
  })

  it('pembagi rata-rata per jam: cuma hari yang jamnya masuk rentang', () => {
    const [a, b, c] = ['2026-11-03', '2026-11-04', '2026-11-05'].map((d) => day(d).start) as [
      Date,
      Date,
      Date,
    ]
    // siang ke siang, 2 x 24 jam: 3 hari produksi tersentuh, tapi tiap jam cuma terjadi 2 kali
    const [from, to] = [new Date(a.getTime() + 6 * H), new Date(c.getTime() + 6 * H)]
    expect([0, 5, 6, 23].map((h) => daysWithHour([a, b, c], h, from, to))).toEqual([2, 2, 2, 2])
    // hari berjalan: jam yang belum datang tidak ikut membagi
    expect(daysWithHour([a, b], 20, a, new Date(b.getTime() + 3 * H))).toBe(1)
  })

  it('rentang kosong: tanpa batang', () => {
    const at = day('2026-11-03').start
    expect(chartSlots(INITIAL_SCHEDULE, at, at)).toMatchObject({ days: [], starts: [], hours: [] })
  })
})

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

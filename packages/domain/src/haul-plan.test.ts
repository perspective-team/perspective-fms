import { describe, expect, it } from 'vitest'
import { haulAchievement, haulPlanBetween, haulPlanMonths, haulPlanPace } from './haul-plan'
import { INITIAL_SCHEDULE, SCHEDULE_ORIGIN, type ShiftSchedule } from './shift'

describe('haulPlanBetween', () => {
  const plans = [
    { month: '2020-03', planTon: 31_000 },
    { month: '2020-04', planTon: 60_000 },
  ]
  const between = (from: string, to: string) =>
    haulPlanBetween(plans, new Date(from), new Date(to), INITIAL_SCHEDULE)

  it('satu hari, setengah hari, dan rentang yang melewati ganti bulan', () => {
    expect(between('2020-03-09T22:00:00Z', '2020-03-10T22:00:00Z')).toBeCloseTo(1000, 6)
    expect(between('2020-03-09T22:00:00Z', '2020-03-10T10:00:00Z')).toBeCloseTo(500, 6)
    // hari produksi 31 Maret (1.000) + 1 April (2.000)
    expect(between('2020-03-30T22:00:00Z', '2020-04-01T22:00:00Z')).toBeCloseTo(3000, 6)
  })

  it('hari terakhir bulan tidak menyentuh bulan berikutnya, dan desember lanjut ke januari', () => {
    const months = (from: string, to: string) =>
      haulPlanMonths(new Date(from), new Date(to), INITIAL_SCHEDULE)
    expect(months('2020-03-30T22:00:00Z', '2020-03-31T22:00:00Z')).toEqual(['2020-03'])
    expect(months('2020-12-30T22:00:00Z', '2021-01-01T22:00:00Z')).toEqual(['2020-12', '2021-01'])
  })

  it('ada bulan tanpa plan = null, rentang kosong = 0', () => {
    expect(between('2020-02-27T22:00:00Z', '2020-03-02T22:00:00Z')).toBeNull()
    expect(between('2020-03-10T22:00:00Z', '2020-03-10T22:00:00Z')).toBe(0)
  })
})

const pace = (at: string, planTon = 31_000, month = '2020-03') =>
  haulPlanPace({ month, planTon }, new Date(at), INITIAL_SCHEDULE)

describe('haulPlanPace (WITA, hari produksi 06:00 sampai 06:00)', () => {
  it('plan harian = plan / hari di bulan itu, per jam = harian / 24', () => {
    const p = pace('2020-03-10T22:00:00Z')
    expect(p.days).toBe(31)
    expect(p.perDay).toBe(1000)
    expect(p.perHour).toBeCloseTo(1000 / 24, 9)
    expect(pace('2020-02-10T22:00:00Z', 29_000, '2020-02').perDay).toBe(1000)
  })

  it('plan sampai sekarang = hari produksi yang lewat, hari berjalan dihitung sebagian', () => {
    // 11 Maret 06:00 WITA: tepat 10 hari produksi selesai
    expect(pace('2020-03-10T22:00:00Z')).toMatchObject({ elapsedDays: 10, toDate: 10_000 })
    // 11 Maret 18:00 WITA: setengah hari lagi
    expect(pace('2020-03-11T10:00:00Z')).toMatchObject({ elapsedDays: 10.5, toDate: 10_500 })
  })

  it('jam 03:00 tanggal 1 masih hari produksi bulan sebelumnya', () => {
    const at = '2020-03-31T19:00:00Z' // 1 April 03:00 WITA
    expect(pace(at).elapsedDays).toBeCloseTo(30 + 21 / 24, 9)
    expect(pace(at, 30_000, '2020-04').toDate).toBe(0)
  })

  it('bulan belum mulai = 0, bulan sudah lewat = plan penuh', () => {
    expect(pace('2020-02-15T00:00:00Z')).toMatchObject({ elapsedDays: 0, toDate: 0 })
    expect(pace('2020-05-15T00:00:00Z')).toMatchObject({ elapsedDays: 31, toDate: 31_000 })
    expect(pace('2021-01-15T00:00:00Z').toDate).toBe(31_000)
  })

  it('selisih dua titik waktu = plan untuk rentang itu', () => {
    const from = pace('2020-03-10T22:00:00Z').toDate
    const to = pace('2020-03-11T10:00:00Z').toDate
    expect(to - from).toBe(500)
  })

  it('hari ganti jadwal lebih panjang: pecahan hari dihitung dari panjang hari itu', () => {
    // 10 Maret mulai 06:00, jadwal baru 07:00 berlaku 11 Maret: hari produksi 10 Maret 25 jam
    const v = { dsIshomaStart: '11:30', nsIshomaStart: '23:30' }
    const schedule: ShiftSchedule = [
      { ...v, effectiveFrom: SCHEDULE_ORIGIN, transitionStart: null, dsStart: '06:00', nsStart: '18:00' },
      {
        ...v,
        effectiveFrom: new Date('2020-03-10T23:00:00Z'),
        transitionStart: new Date('2020-03-10T10:00:00Z'),
        dsStart: '07:00',
        nsStart: '19:00',
      },
    ]
    const at = new Date('2020-03-10T10:30:00Z') // 12,5 jam sesudah 06:00
    expect(haulPlanPace({ month: '2020-03', planTon: 31_000 }, at, schedule).elapsedDays).toBe(9.5)
  })
})

describe('haulAchievement', () => {
  it('capaian dan selisih, null kalau plan atau aktual belum ada', () => {
    expect(haulAchievement(1000, 900)).toEqual({ pct: 0.9, diff: -100 })
    expect(haulAchievement(1000, 1250)).toEqual({ pct: 1.25, diff: 250 })
    expect(haulAchievement(1000, null)).toEqual({ pct: null, diff: null })
    expect(haulAchievement(null, 900)).toEqual({ pct: null, diff: null })
  })
})

import { describe, expect, it } from 'vitest'
import { computeTimeModel, engineSecondsBetween, sumStatusSeconds, timeBucket } from './time-model'

describe('engineSecondsBetween', () => {
  it('hanya menghitung selang dengan mesin hidup, tanpa data putus/telat', () => {
    expect(engineSecondsBetween(1_000, 6_000, true)).toBe(5)
    expect(engineSecondsBetween(1_000, 6_000, false)).toBe(0)
    expect(engineSecondsBetween(0, 6_000, true)).toBe(0) // belum ada sampel sebelumnya
    expect(engineSecondsBetween(6_000, 6_000, true)).toBe(0) // duplikat
    expect(engineSecondsBetween(6_000, 1_000, true)).toBe(0) // telat
    expect(engineSecondsBetween(1_000, 32_000, true)).toBe(0) // putus > 30 detik
  })
})

describe('model waktu PA/MA/UA/EU', () => {
  it('rumus sesuai 03-domain bagian 3', () => {
    // W = 8 jam (7 operasi + 1 delay), S = 2 jam, R = 1 jam, T = 11 jam
    const h = 3600
    const tm = computeTimeModel({
      operating: 7 * h,
      delay: 1 * h,
      standby: 2 * h,
      breakdown: 0.5 * h,
      maintenance: 0.5 * h,
    })
    expect(tm.W).toBe(8 * h)
    expect(tm.PA).toBeCloseTo(10 / 11)
    expect(tm.MA).toBeCloseTo(8 / 9)
    expect(tm.UA).toBeCloseTo(8 / 10)
    expect(tm.EU).toBeCloseTo(8 / 11)
    expect(tm.EWH).toBe(7 * h) // operating saja, delay tidak dihitung
  })

  it('standby saat hujan tidak menurunkan UA, PA/MA/EU tetap', () => {
    const h = 3600
    const s = { operating: 7 * h, delay: 1 * h, standby: 2 * h, breakdown: 1 * h }
    const dry = computeTimeModel(s)
    const wet = computeTimeModel(s, 1.5 * h)
    expect(wet.SRain).toBe(1.5 * h)
    expect(wet.UA).toBeCloseTo(8 / 8.5)
    expect([wet.PA, wet.MA, wet.EU]).toEqual([dry.PA, dry.MA, dry.EU])
    // S_hujan tidak pernah lebih dari S atau negatif
    expect(computeTimeModel(s, 9 * h).UA).toBe(1)
    expect(computeTimeModel(s, -5).UA).toBeCloseTo(0.8)
  })

  it('offline tidak dihitung', () => {
    const tm = computeTimeModel({ operating: 100, offline: 900 })
    expect(tm.T).toBe(100)
    expect(tm.PA).toBe(1)
    expect(tm.offline).toBe(900)
  })

  it('tanpa data hasilnya null, bukan NaN', () => {
    const tm = computeTimeModel({})
    expect(tm.PA).toBeNull()
    expect(tm.EU).toBeNull()
  })

  it('jumlah & bucket', () => {
    expect(sumStatusSeconds([{ operating: 1 }, { operating: 2, standby: 3 }])).toEqual({
      operating: 3,
      standby: 3,
    })
    expect(timeBucket('delay')).toBe('W')
    expect(timeBucket('maintenance')).toBe('R')
    expect(timeBucket('offline')).toBe('X')
  })
})

import { describe, expect, it } from 'vitest'
import { effectiveWorkingHours, isRain, prodPerWorkHour, rainSeconds, rainWindows } from './weather'

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 8, h, m))

describe('jam hujan, EWH, produktivitas', () => {
  it('cuma kondisi hujan yang dihitung', () => {
    expect(isRain('hujan_ringan')).toBe(true)
    expect(isRain('hujan_lebat')).toBe(true)
    expect(isRain('berawan')).toBe(false)
  })

  it('hujan dipotong di batas shift, yang belum ditutup dihitung sampai sekarang', () => {
    const spans = [
      { startedAt: at(21), endedAt: at(23), condition: 'hujan_lebat' }, // mulai sebelum shift
      { startedAt: at(23), endedAt: at(23, 30), condition: 'cerah' },
      { startedAt: at(23, 30), endedAt: null, condition: 'hujan_ringan' }, // masih hujan
    ]
    // shift mulai 22:00, sekarang 00:00 besok: 1 jam + 30 menit
    expect(rainSeconds(spans, at(22), at(24))).toBe(1.5 * 3600)
  })

  it('potongan hujan dipotong di batas, cerah dilewati, urut waktu', () => {
    const spans = [
      { startedAt: at(23, 30), endedAt: null, condition: 'hujan_ringan' },
      { startedAt: at(21), endedAt: at(23), condition: 'hujan_lebat' },
      { startedAt: at(23), endedAt: at(23, 30), condition: 'cerah' },
    ]
    expect(rainWindows(spans, at(22), at(24))).toEqual([
      { from: at(22), to: at(23) },
      { from: at(23, 30), to: at(24) },
    ])
  })

  it('di luar rentang = 0', () => {
    expect(rainSeconds([{ startedAt: at(1), endedAt: at(2), condition: 'hujan_lebat' }], at(3), at(4))).toBe(
      0,
    )
  })

  it('jam kerja tanpa hujan = jam berjalan dikurangi jam hujan, tidak pernah negatif', () => {
    expect(effectiveWorkingHours(6 * 3600, 1.5 * 3600)).toBe(4.5)
    expect(effectiveWorkingHours(3600, 7200)).toBe(0)
  })

  it('produktivitas per EWH, penyebut minimal 0,1 jam', () => {
    expect(prodPerWorkHour(9000, 4.5)).toBe(2000)
    expect(prodPerWorkHour(100, 0)).toBe(1000)
  })
})

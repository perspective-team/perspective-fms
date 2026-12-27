import { describe, expect, it } from 'vitest'
import { monthGrid, moveDay } from './month-grid'

describe('monthGrid', () => {
  it('minggu mulai Senin, cuma minggu yang menyentuh bulan itu', () => {
    const g = monthGrid('2026-12-24')
    expect(g[0]).toBe('2026-11-30')
    expect(g.at(-1)).toBe('2027-01-03')
    expect(g).toHaveLength(35)
  })
  it('bulan yang mulai hari Senin tidak dapat baris kosong', () => {
    expect(monthGrid('2027-02-10')[0]).toBe('2027-02-01')
    expect(monthGrid('2027-02-10')).toHaveLength(28)
  })
})

describe('moveDay', () => {
  it('panah = hari/minggu, PageUp/PageDown = bulan (dipotong ke akhir bulan), tidak lewat batas', () => {
    expect(moveDay('2026-12-24', 'ArrowLeft', undefined, '2026-12-26')).toBe('2026-12-23')
    expect(moveDay('2026-12-24', 'ArrowDown', undefined, '2026-12-26')).toBe('2026-12-26')
    expect(moveDay('2026-12-03', 'ArrowUp', undefined, '2026-12-26')).toBe('2026-11-26')
    expect(moveDay('2026-03-31', 'PageUp', undefined, '2026-12-26')).toBe('2026-02-28')
    expect(moveDay('2026-12-24', 'PageDown', undefined, '2026-12-26')).toBe('2026-12-26')
    expect(moveDay('2026-12-24', 'x', undefined, '2026-12-26')).toBeNull()
    expect(moveDay('2026-12-24', 'PageUp', '2026-12-20')).toBe('2026-12-20')
    expect(moveDay('2026-12-24', 'PageDown')).toBe('2027-01-24')
  })
})

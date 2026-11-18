import { describe, expect, it } from 'vitest'
import { mechanicAssignMode, suggestBreakdownCategory } from './breakdown'

describe('suggestBreakdownCategory', () => {
  it.each([
    ['Rem blong di turunan', 'B06'],
    ['ban depan kiri bocor', 'B01'],
    ['bocor', 'B01'],
    ['Mesin overheat, asap putih', 'B02'],
    ['selang hidrolik bocor, oli menetes', 'B03'],
    ['Hose boom pecah', 'B03'],
    ['aki soak, tidak bisa starter', 'B04'],
    ['kopling slip, gigi susah masuk', 'B05'],
    ['track putus', 'B07'],
    ['nabrak tanggul', 'B08'],
    ['MESIN mati mendadak', 'B02'],
  ])('%s -> %s', (text, code) => {
    expect(suggestBreakdownCategory(text)).toBe(code)
  })

  it('cocok kata utuh saja', () => {
    expect(suggestBreakdownCategory('kaca remuk')).toBeNull()
    expect(suggestBreakdownCategory('bantuan dong')).toBeNull()
  })

  it('null untuk teks kosong atau tanpa kata kunci', () => {
    expect(suggestBreakdownCategory('')).toBeNull()
    expect(suggestBreakdownCategory(null)).toBeNull()
    expect(suggestBreakdownCategory('unit tidak mau jalan')).toBeNull()
  })
})

describe('mechanicAssignMode', () => {
  it('tugaskan setelah diterima, ganti selama di jalan, tidak saat perbaikan', () => {
    expect(mechanicAssignMode('reported')).toBeNull()
    expect(mechanicAssignMode('acknowledged')).toBe('assign')
    expect(mechanicAssignMode('mechanic_dispatched')).toBe('reassign')
    expect(mechanicAssignMode('in_repair')).toBeNull()
    expect(mechanicAssignMode('resolved')).toBeNull()
  })
})

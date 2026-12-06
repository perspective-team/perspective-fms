import { describe, expect, it } from 'vitest'
import { nextSort, reportCell, rowMatches, sortRows } from './report-table'

const cols = [
  { header: 'Unit', key: 'unit' },
  { header: 'Volume', key: 'vol', numFmt: '#,##0' },
  { header: 'Waktu', key: 'ts', numFmt: 'dd mmm yyyy hh:mm' },
]
const rows = [
  { unit: 'DT-10', vol: 1200, ts: '2026-12-01T03:00:00.000Z' },
  { unit: 'DT-9', vol: null, ts: '2026-11-30T23:00:00.000Z' },
  { unit: 'EX-01', vol: 80, ts: null },
]

describe('rowMatches', () => {
  it('cari teks sel yang tampil, huruf besar/kecil diabaikan, semua kata harus ada', () => {
    expect(rows.filter((r) => rowMatches(r, cols, 'dt')).map((r) => r.unit)).toEqual(['DT-10', 'DT-9'])
    expect(rows.filter((r) => rowMatches(r, cols, 'ex-01 80')).map((r) => r.unit)).toEqual(['EX-01'])
    // angka dicari dalam format tampil (1.200), bukan nilai mentah
    expect(rowMatches(rows[0] as never, cols, reportCell(1200, '#,##0'))).toBe(true)
    expect(rows.filter((r) => rowMatches(r, cols, 'tidak-ada'))).toEqual([])
    expect(rows.filter((r) => rowMatches(r, cols, '  '))).toHaveLength(3)
  })
})

describe('sortRows', () => {
  it('angka naik/turun, sel kosong selalu di bawah', () => {
    expect(sortRows(rows, { key: 'vol', dir: 'asc' }).map((r) => r.unit)).toEqual(['EX-01', 'DT-10', 'DT-9'])
    expect(sortRows(rows, { key: 'vol', dir: 'desc' }).map((r) => r.unit)).toEqual(['DT-10', 'EX-01', 'DT-9'])
  })

  it('teks urutan alami (DT-9 sebelum DT-10)', () => {
    expect(sortRows(rows, { key: 'unit', dir: 'asc' }).map((r) => r.unit)).toEqual(['DT-9', 'DT-10', 'EX-01'])
  })

  it('tanggal ISO dan Date diurut sebagai waktu', () => {
    expect(sortRows(rows, { key: 'ts', dir: 'asc' }).map((r) => r.unit)).toEqual(['DT-9', 'DT-10', 'EX-01'])
    const dates = [{ d: new Date('2026-12-02') }, { d: new Date('2026-01-05') }]
    expect(sortRows(dates, { key: 'd', dir: 'desc' })[0]?.d.getUTCMonth()).toBe(11)
    const days = [{ d: '2026-12-10' }, { d: '2026-12-09' }]
    expect(sortRows(days, { key: 'd', dir: 'asc' }).map((r) => r.d)).toEqual(['2026-12-09', '2026-12-10'])
  })

  it('tanpa urutan: salinan urutan asli, data asli tidak berubah', () => {
    const out = sortRows(rows, null)
    expect(out).toEqual(rows)
    expect(out).not.toBe(rows)
    sortRows(rows, { key: 'unit', dir: 'desc' })
    expect(rows[0]?.unit).toBe('DT-10')
  })
})

describe('nextSort', () => {
  it('naik, turun, lalu urutan asli; kolom lain mulai dari naik', () => {
    const a = nextSort(null, 'vol')
    expect(a).toEqual({ key: 'vol', dir: 'asc' })
    const b = nextSort(a, 'vol')
    expect(b).toEqual({ key: 'vol', dir: 'desc' })
    expect(nextSort(b, 'vol')).toBeNull()
    expect(nextSort(b, 'unit')).toEqual({ key: 'unit', dir: 'asc' })
  })
})

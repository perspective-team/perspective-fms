// Import plan hauling: baca sheet Excel (tanpa DB). Semua angka di sini karangan.
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { haulTypeFromName } from '@/lib/haul-plan'
import { parseMonth, readHaulPlanSheet } from './haul-plan-import'

type Cell = string | number | Date | null | ExcelJS.CellFormulaValue
const HEAD = ['Month', 'Plan Prod', 'Actual Prod', 'Plan PTY']

async function read(rows: Cell[][], sheet = 'Query result') {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(sheet)
  for (const r of rows) ws.addRow(r)
  return readHaulPlanSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}
async function rowsOf(rows: Cell[][]) {
  const out = await read(rows)
  if ('error' in out) throw new Error(out.error)
  return out
}

describe('parseMonth', () => {
  it.each([
    ['Jan-26', '2026-01'],
    ['Mei 2026', '2026-05'],
    ['may-26', '2026-05'],
    ['Agu-26', '2026-08'],
    ['Agustus 2026', '2026-08'],
    ['Okt/26', '2026-10'],
    [' Desember-2026 ', '2026-12'],
    ['Dec-26', '2026-12'],
  ])('%s', (text, month) => expect(parseMonth(text)).toBe(month))

  it.each(['Jun', '26-Jan', 'Foo-26', 'Total', '2026', 'Jan-026', ''])('%s bukan bulan', (text) =>
    expect(parseMonth(text)).toBeNull(),
  )
})

describe('haulTypeFromName', () => {
  it('Inggris, Indonesia, dan yang tidak jelas', () => {
    expect(haulTypeFromName('hauling_internal_2026.xlsx')).toBe('internal')
    expect(haulTypeFromName('Hauling Eksternal.xlsx')).toBe('external')
    expect(haulTypeFromName('hauling-EXTERNAL.xlsx')).toBe('external')
    expect(haulTypeFromName('plan.xlsx')).toBeNull()
    expect(haulTypeFromName('internal dan eksternal.xlsx')).toBeNull()
  })
})

describe('readHaulPlanSheet', () => {
  it('kolom dicari dari judul, urutan bebas, kolom lain dan baris triwulan/YTD tidak ikut', async () => {
    const out = await rowsOf([
      ['Judul laporan'],
      ['Plan PTY', 'Actual Prod', 'Month', 'Plan Prod'],
      [9, 90, 'Jan-26', 100],
      [9, null, 'Feb-26', 200.456],
      [9, null, 'Mar-26', 300],
      [9, 90, 'Q1 - 26', 600.46],
      [9, 90, 'YTD - 26', 600],
    ])
    expect(out.rows.map((r) => [r.n, r.month, r.planTon, r.reportedTon, r.errors])).toEqual([
      [3, '2026-01', 100, 90, []],
      [4, '2026-02', 200.46, null, []],
      [5, '2026-03', 300, null, []],
    ])
    expect(out.warnings).toEqual([])
  })

  it('Actual Prod boleh tidak ada, sel tanggal dan rumus dibaca hasilnya', async () => {
    const out = await rowsOf([
      ['Month', 'Plan Prod'],
      [new Date('2026-04-01T00:00:00Z'), { formula: '50+50', result: 100 } as ExcelJS.CellFormulaValue],
      // Excel mengubah ketikan "May-26" jadi 26 Mei tahun berjalan
      [new Date('2026-05-26T00:00:00Z'), 100],
    ])
    expect(out.rows.map((r) => [r.month, r.planTon, r.reportedTon, r.errors])).toEqual([
      ['2026-04', 100, null, []],
      ['2026-05', 100, null, []],
    ])
    expect(out.rows[0]?.warnings).toEqual([])
    expect(out.rows[1]?.warnings[0]).toMatch(/bukan tanggal 1/)
  })

  it('plan kosong dilewati dengan peringatan, tidak pernah jadi 0', async () => {
    const out = await rowsOf([HEAD, ['Jan-26', null, 50], ['Feb-26', '  ', null]])
    expect(out.rows.map((r) => [r.planTon, r.errors.length, r.warnings.length])).toEqual([
      [null, 0, 1],
      [null, 0, 1],
    ])
  })

  it.each<[string, Cell[], RegExp]>([
    ['teks', ['Jan-26', '1.000', null], /Plan Prod.*bukan angka/],
    ['nol', ['Jan-26', 0, null], /Plan Prod.*lebih dari 0/],
    ['minus', ['Jan-26', -5, null], /Plan Prod.*lebih dari 0/],
    ['dibulatkan jadi nol', ['Jan-26', 0.001, null], /Plan Prod.*lebih dari 0/],
    ['terlalu besar', ['Jan-26', 1e11, null], /Plan Prod.*terlalu besar/],
    ['rumus tanpa hasil', ['Jan-26', { formula: 'A1' } as ExcelJS.CellFormulaValue, null], /bukan angka/],
    ['aktual teks', ['Jan-26', 100, 'n/a'], /Actual Prod.*bukan angka/],
    ['aktual nol', ['Jan-26', 100, 0], /Actual Prod.*lebih dari 0/],
    ['bulan tidak dikenal', ['Total', 100, null], /Bulan "Total" tidak dikenal/],
    ['bulan kosong', [null, 100, null], /Kolom Month kosong/],
    ['bulan angka', [202601, 100, null], /tidak dikenal/],
    // "Jan-27" diketik di 2026: Excel menyimpannya sebagai 27 Januari 2026
    ['tahun berubah jadi hari', [new Date('2026-01-27T00:00:00Z'), 100, null], /tahunnya bisa salah/],
  ])('baris salah: %s', async (_n, row, msg) => {
    const out = await rowsOf([HEAD, ['Dec-25', 10, null], row])
    expect(out.rows[0]?.errors).toEqual([])
    expect(out.rows[1]?.errors).toHaveLength(1)
    expect(out.rows[1]?.errors[0]).toMatch(msg)
  })

  it('bulan yang sama dua kali: baris kedua salah dan menyebut baris pertama', async () => {
    const out = await rowsOf([HEAD, ['Jan-26', 10, null], ['Januari 2026', 11, null]])
    expect(out.rows[0]?.errors).toEqual([])
    expect(out.rows[1]?.errors[0]).toMatch(/sudah ada di baris 2/)
  })

  it('triwulan tidak cocok dengan jumlah bulannya: peringatan, bukan error', async () => {
    const months: Cell[][] = [
      ['Jan-26', 10, 5],
      ['Feb-26', 10, 5],
      ['Mar-26', 10, null],
    ]
    expect((await rowsOf([HEAD, ...months, ['Q1 - 26', 30, 10]])).warnings).toEqual([])
    const bad = await rowsOf([HEAD, ...months, ['Q1 - 26', 45, 10]])
    expect(bad.warnings).toHaveLength(1)
    expect(bad.warnings[0]).toMatch(/Q1 - 26.*Plan Prod.*45.*30/)
    expect(bad.rows.every((r) => r.errors.length === 0)).toBe(true)
  })

  it('judul tidak ada, tanpa bulan, kebanyakan baris, dan bukan Excel: pesan jelas', async () => {
    expect(
      await read([
        ['Month', 'Produksi'],
        ['Jan-26', 1],
      ]),
    ).toMatchObject({
      error: expect.stringContaining('Plan Prod'),
    })
    expect(await read([HEAD, ['Q1 - 26', 3, 3]])).toMatchObject({
      error: expect.stringContaining('Belum ada baris bulan'),
    })
    const many = Array.from({ length: 61 }, (_, i): Cell[] => [`Jan-${1900 + i}`, 1, null])
    expect(await read([HEAD, ...many])).toMatchObject({ error: expect.stringContaining('60') })
    expect(await readHaulPlanSheet(new TextEncoder().encode('bukan excel').buffer)).toMatchObject({
      error: expect.stringContaining('bukan Excel'),
    })
  })
})

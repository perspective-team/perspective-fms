import type { HaulPlan } from '@fms/shared'
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { guessHaulGroup } from '@/lib/haul-plan'
import { checkPlanRows, parseMonth, readPlanSheet } from './haul-plan-import'

const HEAD = [
  'Month',
  'Plan Prod',
  'Actual Prod',
  '%Achievement',
  'Plan Distance',
  'Plan UA',
  'Plan EWH',
  'Plan FR',
  'Plan Fuel Consumption',
]

async function sheet(rows: unknown[][], head: string[] = HEAD): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Query result')
  ws.addRow(head)
  for (const r of rows) ws.addRow(r)
  return (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer
}
const row = (month: unknown, prod: unknown, fr: unknown = 0.07): unknown[] => [
  month,
  prod,
  1,
  2,
  28000,
  82,
  40000,
  fr,
  1000,
]
async function read(rows: unknown[][]) {
  const r = await readPlanSheet(await sheet(rows))
  if ('error' in r) throw new Error(r.error)
  return r
}

describe('parseMonth', () => {
  it('bulan Inggris, Indonesia, ISO, dan sel tanggal', () => {
    expect(['Jan-26', 'Mei 2026', "Des'26", 'October 2026', '2026-08'].map(parseMonth)).toEqual([
      '2026-01',
      '2026-05',
      '2026-12',
      '2026-10',
      '2026-08',
    ])
    expect(parseMonth(new Date('2026-03-01T00:00:00Z'))).toBe('2026-03')
    // "Mar-26" dan "Jan-27" yang diketik di 2026 dan diubah Excel jadi tanggal
    expect(parseMonth(new Date('2026-03-26T00:00:00Z'))).toBe('2026-03')
    expect(parseMonth(new Date('2026-01-27T00:00:00Z'))).toBeNull()
    expect(['Q1 - 26', 'YTD - 26', 'xyz-26', '2026-13', ''].map(parseMonth)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ])
  })
})

describe('import plan bulanan', () => {
  it('membaca kolom plan saja, kuartal dan YTD dilewati', async () => {
    const r = await read([row('Jan-26', 241450), row('Q1 - 26', 9), row('YTD - 26', 9)])
    expect(r.skipped).toEqual(['Q1 - 26', 'YTD - 26'])
    const [p] = checkPlanRows('internal', r.rows, [])
    expect(p).toMatchObject({
      status: 'new',
      errors: [],
      plan: {
        group: 'internal',
        month: '2026-01',
        productionTon: 241450,
        uaUnits: 82,
        paUnits: null,
        fuelRatio: 0.07,
      },
    })
  })

  it('bulan yang sudah ada: menimpa kalau beda, tidak berubah kalau sama; kelompok lain tidak ikut', async () => {
    const r = await read([row('Jan-26', 100), row('Feb-26', 200)])
    const first = checkPlanRows('internal', r.rows, []).map((x) => x.plan as HaulPlan)
    const [jan, feb] = first as [HaulPlan, HaulPlan]
    const again = checkPlanRows('internal', r.rows, [jan, { ...feb, productionTon: 1 }])
    expect(again.map((x) => x.status)).toEqual(['same', 'replace'])
    expect(checkPlanRows('external', r.rows, first).map((x) => x.status)).toEqual(['new', 'new'])
    // aktual klien kosong di file baru: aktual tersimpan dipertahankan, bukan perubahan
    const blank = r.rows.map((x) => ({ ...x, cells: { ...x.cells, reportedTon: null } }))
    expect(first[0]?.reportedTon).toBe(1)
    expect(checkPlanRows('internal', blank, first).map((x) => x.status)).toEqual(['same', 'same'])
  })

  it('baris salah ditandai: bulan dobel, bukan angka, kosong, minus', async () => {
    const r = await read([
      row('Jan-26', 100),
      row('Jan-26', 100),
      row('Feb-26', '1.234,5'),
      row('Mar-26', null),
      row('Apr-26', -1),
      row('Foo', 1),
    ])
    const out = checkPlanRows('internal', r.rows, [])
    expect(out.map((x) => x.status)).toEqual(['new', 'error', 'error', 'error', 'error', 'error'])
    expect(out.slice(1).every((x) => x.plan === null && x.errors.length === 1)).toBe(true)
  })

  it('aktual bukan angka ("-", rumus galat): plan bulan itu tetap diimport dengan peringatan', async () => {
    const r = await read([row('Jan-26', 100)])
    const cells = { ...r.rows[0]?.cells, reportedTon: '-' }
    const [x] = checkPlanRows('internal', [{ ...(r.rows[0] as (typeof r.rows)[0]), cells }], [])
    expect(x).toMatchObject({ status: 'new', errors: [], plan: { productionTon: 100, reportedTon: null } })
    expect(x?.warnings).toHaveLength(1)
  })

  it('fuel ratio yang jauh dari bulan lain diberi peringatan, tetap boleh diimport', async () => {
    const r = await read([row('Oct-26', 1, 0.0424), row('Nov-26', 1, 0.0408), row('Dec-26', 1, 0.0601)])
    const out = checkPlanRows('external', r.rows, [])
    expect(out.map((x) => x.warnings.length)).toEqual([0, 0, 1])
    expect(out[2]?.plan).not.toBeNull()
  })

  it('hasil rumus dipakai, file tanpa kolom plan ditolak', async () => {
    const r = await read([row('Jan-26', { formula: '1+1', result: 2 })])
    expect(checkPlanRows('internal', r.rows, [])[0]?.plan?.productionTon).toBe(2)
    expect(await readPlanSheet(await sheet([['a']], ['Unit']))).toHaveProperty('error')
    expect(await readPlanSheet(new TextEncoder().encode('bukan excel').buffer as ArrayBuffer)).toHaveProperty(
      'error',
    )
  })

  it('kelompok ditebak dari nama file', () => {
    expect(guessHaulGroup('mbma___hauling_saprolite_eksternal_2026.xlsx')).toBe('external')
    expect(guessHaulGroup('mbma___hauling_saprolite_internal_2026.xlsx')).toBe('internal')
    expect(guessHaulGroup('plan.xlsx')).toBeNull()
  })
})

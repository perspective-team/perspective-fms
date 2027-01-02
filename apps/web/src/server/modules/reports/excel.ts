import 'server-only'
import { TZDate } from '@date-fns/tz'
import { currentLocale, siteTimeZone } from '@fms/domain'
import { loadBrand } from '@fms/shared/config'
import ExcelJS from 'exceljs'
import { NextResponse } from 'next/server'
import { tr, translateData } from '@/lib/i18n'

/** ExcelJS menyimpan Date sebagai jam UTC: geser ke jam dinding zona tampilan (sama dengan layar). */
export function wallClock(d: Date): Date {
  const z = new TZDate(d.getTime(), siteTimeZone())
  return new Date(
    Date.UTC(z.getFullYear(), z.getMonth(), z.getDate(), z.getHours(), z.getMinutes(), z.getSeconds()),
  )
}

/** `fmtKey`: format angka diambil dari kolom itu di baris yang sama (satu kolom beda satuan). `planKey`: angka >= nilai kolom itu di baris yang sama hijau, di bawahnya merah. */
export type Column = {
  header: string
  key: string
  width?: number
  numFmt?: string
  fmtKey?: string
  planKey?: string
}
/** `summary`: tabel ringkasan periode; pratinjau tidak menyaring/mengurutkannya (angka total tetap utuh). */
export type SheetSpec = {
  name: string
  note?: string
  summary?: boolean
  columns: Column[]
  rows: Record<string, unknown>[]
}

/** true = capai plan, false = di bawah, null = tidak dibandingkan (pratinjau di reports-view sama). */
function meetsPlan(r: Record<string, unknown>, c: Pick<Column, 'key' | 'planKey'>): boolean | null {
  const v = r[c.key]
  const plan = c.planKey ? r[c.planKey] : null
  return typeof v === 'number' && typeof plan === 'number' && plan > 0 ? v >= plan : null
}

/** Workbook rapi: judul, periode, header tebal, angka diformat, kolom selebar isinya. */
export async function buildWorkbook(
  title: string,
  periodLabel: string,
  siteName: string,
  sheets: SheetSpec[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = loadBrand().name
  wb.created = new Date()
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4 }] })
    ws.mergeCells(1, 1, 1, Math.max(2, s.columns.length))
    ws.getCell(1, 1).value = `${title}: ${s.name}`
    ws.getCell(1, 1).font = { bold: true, size: 14 }
    ws.getCell(2, 1).value = tr('{0}, periode {1}', siteName, periodLabel)
    ws.getCell(2, 1).font = { color: { argb: 'FF4D544D' } }
    if (s.note) {
      ws.getCell(3, 1).value = s.note
      ws.getCell(3, 1).font = { italic: true, color: { argb: 'FF4D544D' } }
    }
    const header = ws.getRow(4)
    s.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1)
      cell.value = c.header
      cell.font = { bold: true }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E7E1' } }
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFCDD3CB' } } }
      cell.alignment = { vertical: 'middle', wrapText: true }
    })
    header.height = 22
    s.rows.forEach((r, ri) => {
      const row = ws.getRow(5 + ri)
      s.columns.forEach((c, ci) => {
        const cell = row.getCell(ci + 1)
        const v = r[c.key]
        const text = typeof v === 'string' && currentLocale() === 'en' ? translateData(v) : v
        cell.value = text instanceof Date ? wallClock(text) : ((text as ExcelJS.CellValue) ?? null)
        const fmt = c.fmtKey ? r[c.fmtKey] : c.numFmt
        if (typeof fmt === 'string') cell.numFmt = fmt
        const ok = meetsPlan(r, c)
        // hijau/merah sama dengan token --st-operating / --st-breakdown
        if (ok !== null) cell.font = { bold: true, color: { argb: ok ? 'FF0CA30C' : 'FFD03B3B' } }
      })
    })
    s.columns.forEach((c, i) => {
      ws.getColumn(i + 1).width = c.width ?? Math.min(40, Math.max(10, c.header.length + 2))
    })
    if (s.rows.length > 0)
      ws.autoFilter = {
        from: { row: 4, column: 1 },
        to: { row: 4 + s.rows.length, column: s.columns.length },
      }
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/** Respon unduhan Excel. */
export const xlsxResponse = (file: Buffer, filename: string) =>
  new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })

export const FMT = {
  int: '#,##0',
  dec1: '#,##0.0',
  dec2: '#,##0.00',
  dec3: '#,##0.000',
  pct: '0.0%',
  dt: 'dd mmm yyyy hh:mm',
  date: 'dd mmm yyyy',
}

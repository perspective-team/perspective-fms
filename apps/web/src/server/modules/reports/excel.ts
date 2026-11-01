import 'server-only'
import { currentLocale } from '@fms/domain'
import ExcelJS from 'exceljs'
import { tr, translateData } from '@/lib/i18n'

export type Column = { header: string; key: string; width?: number; numFmt?: string }
export type SheetSpec = { name: string; columns: Column[]; rows: Record<string, unknown>[] }

/** Workbook rapi: judul, periode, header tebal, angka diformat, kolom selebar isinya. */
export async function buildWorkbook(
  title: string,
  periodLabel: string,
  siteName: string,
  sheets: SheetSpec[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Perspective FMS'
  wb.created = new Date()
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4 }] })
    ws.mergeCells(1, 1, 1, Math.max(2, s.columns.length))
    ws.getCell(1, 1).value = `${title}: ${s.name}`
    ws.getCell(1, 1).font = { bold: true, size: 14 }
    ws.getCell(2, 1).value = tr('{0}, periode {1}', siteName, periodLabel)
    ws.getCell(2, 1).font = { color: { argb: 'FF4D544D' } }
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
        cell.value = text instanceof Date ? text : ((text as ExcelJS.CellValue) ?? null)
        if (c.numFmt) cell.numFmt = c.numFmt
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

export const FMT = { int: '#,##0', dec1: '#,##0.0', dec2: '#,##0.00', pct: '0.0%', dt: 'dd mmm yyyy hh:mm' }

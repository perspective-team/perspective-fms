import 'server-only'
import { currentLocale } from '@fms/domain'
import { tr, translateData } from '@/lib/i18n'
import { type SheetSpec, wallClock } from './excel'

/** Excel butuh BOM supaya UTF-8 (nama operator, huruf Indonesia) tidak terbaca sebagai ANSI. */
const BOM = '﻿'
// Pemisah koma (RFC 4180). Excel berlokal Indonesia kadang mengharap titik koma: catatan di PROGRESS.md > Asumsi.
const SEP = ','

/** Sel diawali = + - @ tab CR dianggap rumus oleh Excel/Sheets: diberi kutip tunggal di depan (CSV injection). */
export function csvCell(v: unknown): string {
  let s: string
  if (v == null) s = ''
  // angka mentah (titik desimal, persen sebagai pecahan 0..1) supaya tetap terbaca mesin; format tampilan ada di xlsx
  else if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  // jam dinding zona tampilan, sama dengan sel Excel: `2026-11-14 07:30`
  else if (v instanceof Date) return wallClock(v).toISOString().slice(0, 16).replace('T', ' ')
  else s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const line = (cells: unknown[]) => cells.map(csvCell).join(SEP)

/** CSV dari lembar yang sama dengan Excel: tiap lembar jadi bagian (judul, catatan, header, baris), dipisah baris kosong. */
export function buildCsv(title: string, periodLabel: string, siteName: string, sheets: SheetSpec[]): string {
  const en = currentLocale() === 'en'
  const out: string[] = [line([title]), line([tr('{0}, periode {1}', siteName, periodLabel)])]
  for (const s of sheets) {
    out.push('', line([s.name]))
    if (s.note) out.push(line([s.note]))
    out.push(line(s.columns.map((c) => c.header)))
    for (const r of s.rows) {
      out.push(
        line(
          s.columns.map((c) => {
            const v = r[c.key]
            return typeof v === 'string' && en ? translateData(v) : v
          }),
        ),
      )
    }
  }
  return `${BOM}${out.join('\r\n')}\r\n`
}

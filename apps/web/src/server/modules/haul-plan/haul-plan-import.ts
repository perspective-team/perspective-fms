/**
 * Baca Excel plan hauling klien (export "Query result"): satu baris per bulan, tanpa DB. Kolom dicari dari judulnya;
 * kolom lain (PTY, EWH, fuel) sengaja tidak dibaca karena turunannya tidak konsisten di file klien.
 */
import { fmtDate, fmtNumber, startOfSiteDate } from '@fms/domain'
import ExcelJS from 'exceljs'
import { monthLabel } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'

const HEADERS = { month: 'Month', plan: 'Plan Prod', reported: 'Actual Prod' } as const
type Key = keyof typeof HEADERS
const KEYS = Object.keys(HEADERS) as Key[]

export const IMPORT_MAX_MONTHS = 60
/** Batas kolom numeric(12,2). */
export const MAX_TON = 9_999_999_999.99

/** Awalan nama bulan Inggris dan Indonesia. */
const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  mei: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  agu: 8,
  ags: 8,
  agt: 8,
  sep: 9,
  oct: 10,
  okt: 10,
  nov: 11,
  dec: 12,
  des: 12,
}

export type SheetRow = {
  n: number
  label: string
  month: string | null
  planTon: number | null
  reportedTon: number | null
  errors: string[]
  warnings: string[]
}

const norm = (s: string) => s.trim().toLowerCase()
export const round2 = (n: number) => Math.round(n * 100) / 100

/** `Jan-26`, `Mei 2026`, `Agustus-26` jadi `YYYY-MM`. Selain itu null. */
export function parseMonth(text: string): string | null {
  const m = /^([a-z]{3,9})[\s\-/.']+(\d{2}|\d{4})$/.exec(norm(text))
  const no = m ? MONTHS[(m[1] as string).slice(0, 3)] : undefined
  if (!m || !no) return null
  return `${(m[2] as string).padStart(4, '20')}-${String(no).padStart(2, '0')}`
}

/** Isi sel: rumus dibaca hasilnya. Rumus tanpa hasil atau error (#REF!) jadi teks, supaya tidak dianggap kosong. */
function cellValue(cell: ExcelJS.Cell): string | number | Date | null {
  const v = cell.formula ? (cell.result ?? '?') : cell.value
  if (v == null) return null
  if (typeof v === 'number' || v instanceof Date) return v
  if (typeof v === 'object' && 'error' in v) return String(v.error)
  return (cell.formula ? String(v) : cell.text).trim() || null
}

/** Satu sel ton: kosong = null, selain angka lebih dari 0 masuk `errors`. */
function readTon(v: ReturnType<typeof cellValue>, column: string, errors: string[]): number | null {
  if (v === null) return null
  if (typeof v !== 'number') {
    errors.push(tr('Kolom {0} bukan angka. Isi angka dalam ton, atau kosongkan.', column))
    return null
  }
  const ton = round2(v)
  if (ton > MAX_TON) errors.push(tr('Kolom {0} terlalu besar. Cek satuannya, harus ton.', column))
  else if (!(ton > 0)) errors.push(tr('Kolom {0} harus lebih dari 0. Kosongkan kalau belum ada.', column))
  else return ton
  return null
}

function readMonth(v: ReturnType<typeof cellValue>, r: SheetRow): string | null {
  if (v === null) r.errors.push(tr('Kolom Month kosong. Isi bulan, mis. Jan-26.'))
  else if (v instanceof Date) {
    const date = v.toISOString().slice(0, 10)
    // "Jan-27" yang diketik di Excel bisa berubah jadi 27 Januari tahun berjalan: tahunnya diam-diam salah
    // hari = 2 angka tahunnya sendiri ("May-26" jadi 26 Mei 2026) masih benar
    const dayOfMonth = date.slice(8)
    if (dayOfMonth !== '01' && dayOfMonth !== date.slice(2, 4)) {
      r.errors.push(
        tr(
          'Sel berisi tanggal {0}, tahunnya bisa salah. Tulis bulan sebagai teks seperti Jan-26, atau pakai tanggal 1.',
          fmtDate(startOfSiteDate(date)),
        ),
      )
      return null
    }
    if (dayOfMonth !== '01')
      r.warnings.push(
        tr(
          'Sel berisi tanggal {0}, bukan tanggal 1. Dibaca sebagai {1}, cek bulan dan tahunnya.',
          fmtDate(startOfSiteDate(date)),
          monthLabel(date.slice(0, 7)),
        ),
      )
    return date.slice(0, 7)
  } else {
    const month = parseMonth(String(v))
    if (!month) r.errors.push(tr('Bulan "{0}" tidak dikenal. Tulis seperti Jan-26.', r.label))
    return month
  }
  return null
}

type Quarter = { label: string; months: string[]; planTon: number | null; reportedTon: number | null }

/** Baris triwulan yang tidak sama dengan jumlah bulannya (toleransi 1 ton untuk pembulatan). */
function quarterWarnings(quarters: Quarter[], rows: SheetRow[]): string[] {
  const out: string[] = []
  for (const q of quarters)
    for (const [key, column] of [
      ['planTon', HEADERS.plan],
      ['reportedTon', HEADERS.reported],
    ] as const) {
      const written = q[key]
      if (written === null) continue
      const sum = rows.reduce((s, r) => s + (r.month && q.months.includes(r.month) ? (r[key] ?? 0) : 0), 0)
      if (Math.abs(written - sum) > 1)
        out.push(
          tr(
            '{0}, kolom {1}: tertulis {2} ton, jumlah bulannya {3} ton. Cek lagi sebelum menyimpan.',
            q.label,
            column,
            fmtNumber(written),
            fmtNumber(sum),
          ),
        )
    }
  return out
}

export async function readHaulPlanSheet(
  file: ArrayBuffer,
): Promise<{ rows: SheetRow[]; warnings: string[] } | { error: string }> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(file)
  } catch {
    return { error: tr('File bukan Excel (.xlsx) yang valid. Simpan ulang sebagai .xlsx lalu coba lagi.') }
  }
  let cols: Partial<Record<Key, number>> | null = null
  const rows: SheetRow[] = []
  const quarters: Quarter[] = []
  const firstRow = new Map<string, number>()

  const readRow = (row: ExcelJS.Row, n: number, c: Partial<Record<Key, number>>) => {
    const get = (k: Key) => (c[k] ? cellValue(row.getCell(c[k])) : null)
    const [month, plan, reported] = [get('month'), get('plan'), get('reported')]
    if (month === null && plan === null && reported === null) return
    const label = (month instanceof Date ? month.toISOString().slice(0, 10) : String(month ?? '')).slice(
      0,
      40,
    )
    if (/^ytd\b/i.test(label)) return
    const q = /^q([1-4])[\s\-/.']*(\d{4}|\d{2})$/i.exec(label)
    if (q) {
      const first = Number(q[1]) * 3 - 2
      const year = (q[2] as string).padStart(4, '20')
      quarters.push({
        label,
        months: [0, 1, 2].map((i) => `${year}-${String(first + i).padStart(2, '0')}`),
        planTon: typeof plan === 'number' ? plan : null,
        reportedTon: typeof reported === 'number' ? reported : null,
      })
      return
    }
    const r: SheetRow = { n, label, month: null, planTon: null, reportedTon: null, errors: [], warnings: [] }
    r.month = readMonth(month, r)
    r.planTon = readTon(plan, HEADERS.plan, r.errors)
    r.reportedTon = readTon(reported, HEADERS.reported, r.errors)
    if (plan === null) r.warnings.push(tr('Plan kosong, bulan ini dilewati.'))
    if (r.month) {
      const first = firstRow.get(r.month)
      if (first) r.errors.push(tr('{0} sudah ada di baris {1}.', monthLabel(r.month), first))
      else firstRow.set(r.month, n)
    }
    rows.push(r)
  }

  for (const ws of wb.worksheets) {
    ws.eachRow((row, n) => {
      if (rows.length > IMPORT_MAX_MONTHS) return
      if (cols) return readRow(row, n, cols)
      const found: Partial<Record<Key, number>> = {}
      row.eachCell((cell, i) => {
        const key = KEYS.find((k) => norm(HEADERS[k]) === norm(String(cell.text ?? '')))
        if (key) found[key] ??= i
      })
      if (found.month && found.plan) cols = found
    })
    if (cols) break
  }
  if (!cols)
    return { error: tr('Kolom Month dan Plan Prod tidak ditemukan. Pakai file Excel plan dari klien.') }
  if (rows.length === 0) return { error: tr('Belum ada baris bulan di file ini, mis. Jan-26.') }
  if (rows.length > IMPORT_MAX_MONTHS)
    return { error: tr('Maksimal {0} bulan per file. Pecah jadi beberapa file.', IMPORT_MAX_MONTHS) }
  return { rows, warnings: rows.some((r) => r.errors.length > 0) ? [] : quarterWarnings(quarters, rows) }
}

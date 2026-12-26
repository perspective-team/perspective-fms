/**
 * Baca plan bulanan dari Excel klien (satu baris per bulan, kolom "Month", "Plan Prod", "Plan EWH", ...). Dari kolom
 * aktual cuma "Actual Prod" yang dibaca, persentase diabaikan, baris kuartal dan YTD dilewati karena dijumlah sendiri dari bulan. Tanpa DB.
 */
import { fmtNumber } from '@fms/domain'
import type { HaulGroup, HaulPlan, HaulPlanValues } from '@fms/shared'
import ExcelJS from 'exceljs'
import type { HaulPlanImportRow } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'

type Key = Exclude<keyof HaulPlanValues, 'month'>
const COLUMNS: Record<Key, string> = {
  productionTon: 'Plan Prod',
  reportedTon: 'Actual Prod',
  distanceM: 'Plan Distance',
  fuelL: 'Plan Fuel Consumption',
  fuelRatio: 'Plan FR',
  ewhH: 'Plan EWH',
  paUnits: 'Plan PA',
  uaUnits: 'Plan UA',
  rainH: 'Plan Rain',
  fogH: 'Plan Fog',
  slipperyH: 'Plan Slippery',
}
const KEYS = Object.keys(COLUMNS) as Key[]
const MONTH_COLUMN = ['month', 'bulan']
const MAX_ROWS = 200

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

// tiga huruf pertama nama bulan, Inggris dan Indonesia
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
  sep: 9,
  oct: 10,
  okt: 10,
  nov: 11,
  dec: 12,
  des: 12,
}

/** `Jan-26`, `Des 2026`, `2026-01`, atau sel tanggal jadi `YYYY-MM`. null = bukan bulan. */
export function parseMonth(v: unknown): string | null {
  // sel tanggal Excel dibaca ExcelJS sebagai UTC
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null
    const iso = v.toISOString()
    // "Jan-27" yang diketik di Excel jadi 27 Januari tahun berjalan: tahunnya diam-diam salah. "Jan-26" di 2026 aman
    return iso.slice(8, 10) === '01' || iso.slice(8, 10) === iso.slice(2, 4) ? iso.slice(0, 7) : null
  }
  const s = String(v ?? '').trim()
  const iso = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(s)
  if (iso) return s
  const m = /^([a-z]{3,9})[\s\-']*(\d{2}|\d{4})$/i.exec(s)
  const month = m ? MONTHS[(m[1] as string).slice(0, 3).toLowerCase()] : undefined
  if (!m || !month) return null
  const year = (m[2] as string).length === 2 ? `20${m[2]}` : (m[2] as string)
  return `${year}-${String(month).padStart(2, '0')}`
}

const isTotalRow = (s: string) => /^(q[1-4]|ytd|total|semester|s[12])\b/i.test(s.trim())

export type RawPlanRow = {
  n: number
  label: string
  month: string | null
  cells: Partial<Record<Key, unknown>>
}

/** Nilai sel: hasil rumus dipakai, bukan rumusnya. */
function cellValue(c: ExcelJS.Cell): unknown {
  const v = c.value
  return v !== null && typeof v === 'object' && 'result' in v ? v.result : v
}

export async function readPlanSheet(
  file: ArrayBuffer,
): Promise<{ rows: RawPlanRow[]; skipped: string[] } | { error: string }> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(file)
  } catch {
    return { error: tr('File bukan Excel (.xlsx) yang valid. Simpan ulang sebagai .xlsx lalu coba lagi.') }
  }
  const ws = wb.worksheets[0]
  if (!ws) return { error: tr('File Excel kosong. Pilih file lain.') }
  let monthCol = 0
  const cols: Partial<Record<Key, number>> = {}
  const rows: RawPlanRow[] = []
  const skipped: string[] = []
  ws.eachRow((row, n) => {
    if (!monthCol) {
      row.eachCell((cell, i) => {
        const h = norm(String(cell.text ?? ''))
        if (MONTH_COLUMN.includes(h)) monthCol = i
        const k = KEYS.find((x) => norm(COLUMNS[x]) === h)
        if (k) cols[k] = i
      })
      return
    }
    const cell = row.getCell(monthCol)
    const label = String(cell.text ?? '').trim()
    if (!label) return
    if (isTotalRow(label)) {
      skipped.push(label)
      return
    }
    const cells: RawPlanRow['cells'] = {}
    for (const k of KEYS) if (cols[k]) cells[k] = cellValue(row.getCell(cols[k] as number))
    rows.push({ n, label, month: parseMonth(cellValue(cell)), cells })
  })
  if (!monthCol || !cols.productionTon)
    return { error: tr('Kolom Month dan Plan Prod tidak ditemukan. Pakai file plan dengan judul kolom itu.') }
  if (rows.length === 0) return { error: tr('Belum ada baris bulan di file ini.') }
  if (rows.length > MAX_ROWS) return { error: tr('Maksimal {0} baris per file.', MAX_ROWS) }
  return { rows, skipped }
}

/** Kosong = null, angka tetap angka. `undefined` = isian bukan angka. */
function toNumber(v: unknown): number | null | undefined {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null
  // teks cuma diterima dalam format polos (1234.5), supaya 1.234 tidak salah dibaca
  const x =
    typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN
  return Number.isFinite(x) ? x : undefined
}

const DECIMALS: Partial<Record<Key, number>> = { distanceM: 1, fuelRatio: 6 }
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d

/** Aktual kosong di file tidak menghapus aktual tersimpan, jadi tidak dihitung beda. */
const samePlan = (old: HaulPlan, next: HaulPlan) =>
  KEYS.every((k) => old[k] === next[k] || (k === 'reportedTon' && next[k] === null))

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s[Math.floor(s.length / 2)] as number) : null
}

/** Cek tiap baris dan bandingkan dengan plan yang sudah tersimpan. */
export function checkPlanRows(
  group: HaulGroup,
  rows: readonly RawPlanRow[],
  existing: readonly HaulPlan[],
): HaulPlanImportRow[] {
  const seen = new Map<string, number>()
  const out = rows.map((r): HaulPlanImportRow => {
    const errors: string[] = []
    const warnings: string[] = []
    if (!r.month) errors.push(tr('Bulan {0} tidak dikenal. Tulis sebagai teks seperti Jan-26.', r.label))
    else if (seen.has(r.month))
      errors.push(tr('Bulan ini sudah ada di baris {0}. Sisakan satu.', seen.get(r.month) as number))
    else seen.set(r.month, r.n)
    const values = {} as Record<Key, number | null>
    for (const k of KEYS) {
      const x = toNumber(r.cells[k])
      // aktual cuma catatan klien ("-" atau rumus galat di bulan berjalan): plan bulan itu tetap bisa disimpan
      if (k === 'reportedTon' && (x === undefined || (x !== null && x < 0))) {
        warnings.push(tr('Kolom {0} bukan angka yang benar, dianggap kosong.', COLUMNS[k]))
        values[k] = null
        continue
      }
      if (x === undefined) errors.push(tr('Kolom {0} bukan angka.', COLUMNS[k]))
      else if (x !== null && x < 0) errors.push(tr('Kolom {0} tidak boleh minus.', COLUMNS[k]))
      values[k] = x == null ? null : round(x, DECIMALS[k] ?? 2)
    }
    if (values.productionTon === null && !errors.length)
      errors.push(tr('Kolom {0} kosong.', COLUMNS.productionTon))
    if (errors.length > 0)
      return { n: r.n, label: r.label, plan: null, status: 'error', errors, warnings: [] }
    const plan = { group, month: r.month as string, ...values } as HaulPlan
    const old = existing.find((p) => p.group === group && p.month === plan.month)
    return {
      n: r.n,
      label: r.label,
      plan,
      status: !old ? 'new' : samePlan(old, plan) ? 'same' : 'replace',
      errors,
      warnings,
    }
  })
  // fuel ratio yang meleset jauh dari bulan lain biasanya salah tempel dari file kelompok lain
  const typical = median(out.flatMap((r) => (r.plan?.fuelRatio ? [r.plan.fuelRatio] : [])))
  for (const r of out) {
    const fr = r.plan?.fuelRatio
    if (fr && typical && Math.abs(fr - typical) / typical > 0.25)
      r.warnings.push(
        tr(
          'Plan FR {0}, bulan lain sekitar {1}. Cek lagi file klien.',
          fmtNumber(fr, 3),
          fmtNumber(typical, 3),
        ),
      )
  }
  return out
}

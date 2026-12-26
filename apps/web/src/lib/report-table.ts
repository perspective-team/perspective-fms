/** Tabel pratinjau Laporan: teks sel, cari, dan urut (murni, dipakai reports-view dan tesnya). */
import { fmtDateTime, fmtNumber, fmtPct } from '@fms/domain'
import { matchesQuery } from '@/components/shell/search-input'

export type ReportColumn = { header: string; key: string; numFmt?: string; planKey?: string }
export type SortState = { key: string; dir: 'asc' | 'desc' } | null

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/

/** Teks sel seperti tampil di layar (dipakai juga untuk pencarian, jadi yang dicari = yang terlihat). */
export function reportCell(v: unknown, fmt?: string): string {
  if (v == null || v === '') return '-'
  if (typeof v === 'number') {
    if (fmt === '0.0%') return fmtPct(v, 1)
    if (fmt === '#,##0.000') return fmtNumber(v, 3)
    if (fmt === '#,##0.00') return fmtNumber(v, 2)
    if (fmt === '#,##0.0') return fmtNumber(v, 1)
    if (fmt === '#,##0') return fmtNumber(v)
    return String(v)
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(v)
  return String(v)
}

/** Baris cocok kalau semua kata pencarian ada di teks sel yang tampil (huruf besar/kecil diabaikan). */
export function rowMatches(row: Record<string, unknown>, columns: readonly ReportColumn[], query: string) {
  return matchesQuery(query, ...columns.map((c) => reportCell(row[c.key], c.numFmt)))
}

/** Nilai pembanding: angka, tanggal ISO jadi waktu, teks apa adanya, kosong = null (selalu di bawah). */
function sortValue(v: unknown): number | string | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  if (v instanceof Date) return v.getTime()
  const s = String(v)
  if (ISO_DATE.test(s)) {
    const t = Date.parse(s)
    if (!Number.isNaN(t)) return t
  }
  return s
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Urut stabil per kolom. Teks pakai urutan alami (DT-9 sebelum DT-10); sel kosong selalu paling bawah. */
export function sortRows<T extends Record<string, unknown>>(rows: readonly T[], sort: SortState): T[] {
  if (!sort) return [...rows]
  const dir = sort.dir === 'asc' ? 1 : -1
  return [...rows].sort((x, y) => {
    const a = sortValue(x[sort.key])
    const b = sortValue(y[sort.key])
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
    const c = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b))
    return c * dir
  })
}

/** Klik header: naik, turun, lalu kembali ke urutan asli laporan. */
export function nextSort(cur: SortState, key: string): SortState {
  if (cur?.key !== key) return { key, dir: 'asc' }
  return cur.dir === 'asc' ? { key, dir: 'desc' } : null
}

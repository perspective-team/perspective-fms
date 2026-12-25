/** Plan hauling bulanan: kontrak `/api/haul-plan*` dan helper kecil yang dipakai layar dan server. Tanpa IO. */
import { fmtMonthYear, startOfSiteDate } from '@fms/domain'
import type { HaulType } from '@fms/shared'

/** Sama di dua bahasa. */
export const HAUL_TYPE_LABEL: Record<HaulType, string> = { internal: 'Internal', external: 'External' }

export type HaulPlanMonth = {
  /** `YYYY-MM` */
  month: string
  planTon: number | null
  /** aktual dari Excel klien, bukan hitungan ritase FMS. null = belum ada */
  reportedTon: number | null
}

/** `GET /api/haul-plan?type=&year=`: selalu 12 bulan. */
export type HaulPlanYear = {
  haulType: HaulType
  year: number
  /** tahun yang bisa dipilih: tahun produksi berjalan + tahun yang punya plan */
  years: number[]
  months: HaulPlanMonth[]
  canImport: boolean
}

export type HaulPlanImportRow = {
  /** nomor baris di Excel */
  n: number
  /** isi kolom Month apa adanya */
  label: string
  month: string | null
  planTon: number | null
  reportedTon: number | null
  /** skip = plan kosong, error = ada isian salah (satu saja = tidak ada yang bisa disimpan) */
  status: 'new' | 'changed' | 'same' | 'skip' | 'error'
  old: { planTon: number; reportedTon: number | null } | null
  errors: string[]
  warnings: string[]
}

export type HaulPlanPreview = {
  rows: HaulPlanImportRow[]
  /** peringatan untuk seluruh file (triwulan tidak cocok, bulan berjalan tidak ada) */
  warnings: string[]
  summary: Record<HaulPlanImportRow['status'], number>
}

export type HaulPlanSaveResult = { created: number; updated: number; same: number }

/** `2026-01` jadi `Jan 2026`. */
export const monthLabel = (month: string) => fmtMonthYear(startOfSiteDate(`${month}-01`))

/** Internal atau external dari nama file (Inggris atau Indonesia). null = tidak jelas, atau menyebut dua-duanya. */
export function haulTypeFromName(name: string): HaulType | null {
  const internal = /intern/i.test(name)
  const external = /e(?:x|ks)tern/i.test(name)
  return internal === external ? null : internal ? 'internal' : 'external'
}

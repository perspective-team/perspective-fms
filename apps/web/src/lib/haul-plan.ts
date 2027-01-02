/** Teks dan DTO plan bulanan hauling (dipakai server dan klien). */
import type { HaulGroup, HaulPlan } from '@fms/shared'
import { localized, tr } from '@/lib/i18n'

export const HAUL_LABEL: Record<HaulGroup, string> = localized({
  internal: 'Hauling internal',
  external: 'Hauling eksternal',
})

/** Keterangan tab Semua: eksternal mengangkut lagi material hasil internal, jadi jumlahnya bukan produksi. */
export const totalHauledNote = () =>
  tr(
    'Total diangkut menjumlahkan internal dan eksternal. Material yang sama bisa terhitung dua kali, jadi ini bukan angka produksi.',
  )

export type HaulPlanDto = HaulPlan & { updatedAt: string; updatedBy: string | null }

/** Baris pratinjau import. `n` = nomor baris di Excel. */
export type HaulPlanImportRow = {
  n: number
  label: string
  /** null kalau baris salah */
  plan: HaulPlan | null
  /** new = bulan baru, replace = menimpa plan lama, same = isinya sama, error = tidak diimport */
  status: 'new' | 'replace' | 'same' | 'error'
  errors: string[]
  /** boleh diimport, tapi angkanya perlu dicek */
  warnings: string[]
}
export type HaulPlanPreview = {
  group: HaulGroup
  rows: HaulPlanImportRow[]
  /** baris kuartal/total yang dilewati (Q1, YTD) */
  skipped: string[]
}

/** Tebak kelompok dari nama file klien, mis. `mbma___hauling_saprolite_eksternal_...xlsx`. */
export function guessHaulGroup(fileName: string): HaulGroup | null {
  if (/e(ks|x)ternal/i.test(fileName)) return 'external'
  return /internal/i.test(fileName) ? 'internal' : null
}

export type PlanMonth = { month: string; plan: number | null; actual: number | null }

/** Tahun yang bisa dipilih di tabel 12 bulan: tahun berjalan + semua tahun yang punya plan, terbaru dulu. */
export const planYears = (plans: readonly HaulPlanDto[], groups: readonly HaulGroup[], thisYear: string) =>
  [...new Set([thisYear, ...plans.filter((p) => groups.includes(p.group)).map((p) => p.month.slice(0, 4))])]
    .sort()
    .reverse()

/** Tahun yang dipilih kalau ada di daftar, kalau tidak tahun berjalan. */
export const pickYear = (years: readonly string[], picked: string | null, thisYear: string) =>
  picked && years.includes(picked) ? picked : thisYear

/** 12 bulan satu kelompok; bulan tanpa plan atau aktual = null. */
export const planMonths = (plans: readonly HaulPlanDto[], group: HaulGroup, year: string): PlanMonth[] =>
  Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`
    const p = plans.find((x) => x.group === group && x.month === month)
    return { month, plan: p?.productionTon ?? null, actual: p?.reportedTon ?? null }
  })

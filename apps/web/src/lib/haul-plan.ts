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

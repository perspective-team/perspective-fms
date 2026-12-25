import {
  currentShiftSchedule,
  plusDays,
  productionDayIn,
  type ShiftSchedule,
  shiftAtIn,
  shiftByDateIn,
} from '@fms/domain'
import { tr } from '@/lib/i18n'

/**
 * Filter waktu seragam (permintaan Abel 15 Des): Shift ini, Hari ini, atau Rentang tanggal (tanggal + jam).
 * `day` = satu hari produksi yang sudah lewat (Ringkasan), `date` = tanggal shift siangnya.
 * Batas hari = hari produksi tambang (mulai Shift Siang), sama dengan `resolvePeriod` di server.
 */
export type PeriodValue =
  | { preset: 'shift' }
  | { preset: 'today' }
  | { preset: 'day'; date: string }
  | { preset: 'custom'; from: Date; to: Date }

export type RangeShortcut = { key: string; label: string; from: Date; to: Date }

const DAY_MS = 86_400_000
/** Sama dengan `MAX_CUSTOM_DAYS` server: rentang lebih panjang membuat hitungan laporan terlalu berat. */
export const MAX_RANGE_MS = 92 * DAY_MS

/** Pesan salah rentang, atau null kalau boleh diterapkan. `to` di masa depan dipotong ke `now` saat diterapkan. */
export function rangeError(
  from: Date | null,
  to: Date | null,
  now: Date,
  maxMs = MAX_RANGE_MS,
): string | null {
  if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
    return tr('Isi tanggal dan jam')
  if (from.getTime() >= now.getTime()) return tr('Waktu awal tidak boleh di masa depan')
  if (to.getTime() <= from.getTime()) return tr('Waktu akhir harus sesudah waktu awal')
  if (Math.min(to.getTime(), now.getTime()) - from.getTime() > maxMs)
    return tr('Rentang maksimal {0}', spanLabel(maxMs))
  return null
}

/** Rentang yang benar-benar dipakai: akhir tidak lewat sekarang. Panggil setelah `rangeError` null. */
export function clampRange(from: Date, to: Date, now: Date): { from: Date; to: Date } {
  return { from, to: to.getTime() > now.getTime() ? now : to }
}

function spanLabel(ms: number): string {
  // 24 jam tetap ditulis jam (Playback), lebih dari sehari baru ditulis hari
  return ms > DAY_MS && ms % DAY_MS === 0
    ? tr('{0} hari', ms / DAY_MS)
    : tr('{0} jam', Math.round(ms / 3_600_000))
}

/** Jalan pintas di popup Rentang tanggal, batasnya sama dengan preset server (7d, 30d, MTD). */
export function defaultShortcuts(
  now: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): RangeShortcut[] {
  const prodDate = shiftAtIn(schedule, now).shiftDate
  const day = (d: string) => productionDayIn(schedule, d)
  const yesterday = day(plusDays(prodDate, -1))
  return [
    { key: 'yesterday', label: tr('Kemarin'), from: yesterday.start, to: yesterday.end },
    { key: '7d', label: tr('7 hari'), from: day(plusDays(prodDate, -6)).start, to: now },
    { key: '30d', label: tr('30 hari'), from: day(plusDays(prodDate, -29)).start, to: now },
    {
      key: 'mtd',
      label: tr('Bulan ini'),
      from: shiftByDateIn(schedule, `${prodDate.slice(0, 8)}01`, 'DS').start,
      to: now,
    },
  ]
}

/** Parameter URL untuk API laporan (`periodQuery` server): `period`, plus `fromAt`/`toAt` (rentang) atau `from`/`to` (hari). */
export function periodParams(v: PeriodValue): Record<string, string> {
  if (v.preset === 'custom')
    return { period: 'custom', fromAt: v.from.toISOString(), toAt: v.to.toISOString() }
  if (v.preset === 'day') return { period: 'custom', from: v.date, to: v.date }
  return { period: v.preset }
}

/** Kunci stabil untuk queryKey TanStack. */
export const periodKey = (v: PeriodValue): string => new URLSearchParams(periodParams(v)).toString()

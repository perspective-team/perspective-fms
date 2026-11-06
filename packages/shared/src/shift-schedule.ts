import { z } from 'zod'
import type { SiteConfig } from './site-config'

/** Jam WITA `HH:MM` 00:00 sampai 23:59. */
export const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/**
 * Satu versi jadwal shift di kabel (Redis, API). `effectiveFrom`/`transitionStart` null = versi awal
 * (berlaku sejak awal waktu). Lihat docs/superpowers/specs/2026-11-07-jam-shift-design.md.
 */
export const shiftScheduleVersionWireSchema = z.object({
  effectiveFrom: z.iso.datetime({ offset: true }).nullable(),
  transitionStart: z.iso.datetime({ offset: true }).nullable(),
  dsStart: hhmmSchema,
  nsStart: hhmmSchema,
  dsIshomaStart: hhmmSchema,
  nsIshomaStart: hhmmSchema,
})

export type ShiftScheduleVersionWire = z.infer<typeof shiftScheduleVersionWireSchema>

/** Jadwal lengkap: versi pertama = versi awal (tanpa waktu), versi berikutnya selalu punya keduanya. */
export const shiftScheduleWireSchema = z
  .array(shiftScheduleVersionWireSchema)
  .min(1)
  .refine(
    (list) =>
      list.every((v, i) =>
        i === 0
          ? v.effectiveFrom === null && v.transitionStart === null
          : v.effectiveFrom !== null && v.transitionStart !== null,
      ),
    { message: 'Versi pertama tanpa waktu berlaku, versi berikutnya wajib punya waktu berlaku dan transisi' },
  )

export type ShiftScheduleWire = z.infer<typeof shiftScheduleWireSchema>

/** Lebar jendela ISHOMA (menit) = durasi x jumlah grup bergiliran, ambil yang terbesar dari `site.json`. */
export function ishomaWindowMinutes(cfg: SiteConfig): number {
  return Math.max(0, ...cfg.schedule.ishoma.map((i) => i.duration_min * i.staggered_groups))
}

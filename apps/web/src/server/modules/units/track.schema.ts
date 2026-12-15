import { z } from 'zod'
import { periodFields, resolvePeriod } from '../reports/period'

/**
 * Rentang playback maksimal. Jejak GPS tiap 5 detik: 24 jam = 17.280 titik, masih di bawah LIMIT 20.000
 * query `track`. Lebih panjang = titik akhir terpotong dan grafik di browser berat.
 */
export const MAX_TRACK_MS = 24 * 3_600_000

/**
 * GET /api/units/:id/track: `period` shift|today|custom (+ `fromAt`/`toAt`, maks 24 jam),
 * atau `hours` lama (jendela mundur dari sekarang, menang kalau dikirim).
 */
export const trackQuery = periodFields
  .extend({
    period: z.enum(['shift', 'today', 'custom']).default('today'),
    hours: z.coerce.number().min(0.25).max(24).optional(),
  })
  .refine(
    (q) => {
      if (q.hours != null || q.period !== 'custom') return true
      if (!q.fromAt || !q.toAt) return false
      const ms = Date.parse(q.toAt) - Date.parse(q.fromAt)
      return ms > 0 && ms <= MAX_TRACK_MS
    },
    { message: 'Rentang playback harus diisi, akhir sesudah awal, maksimal 24 jam', path: ['toAt'] },
  )

/** Jendela waktu jejak dari query yang sudah lolos `trackQuery`. */
export function trackWindow(q: z.infer<typeof trackQuery>, now: Date): { from: Date; to: Date } {
  if (q.hours != null) return { from: new Date(now.getTime() - q.hours * 3_600_000), to: now }
  const { from, to } = resolvePeriod(q, now)
  return { from, to }
}

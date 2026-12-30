import { ALERT_SEVERITIES, ALERT_TYPES, UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'
import { limitCustomRange, periodFields, resolvePeriod } from '../reports/period'

const csv = <T extends string>(values: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(values as unknown as [T, ...T[]])))

export const ALERT_STATUSES = ['open', 'acknowledged', 'in_progress', 'resolved', 'dismissed'] as const

/**
 * Periode: `period` shift|today|custom (+ `fromAt`/`toAt`, maks 92 hari) seperti laporan,
 * atau `hours` lama (jam mundur dari sekarang, dipakai lonceng topbar; menang kalau dikirim).
 */
export const listAlertsQuery = limitCustomRange(
  periodFields.extend({
    status: csv(ALERT_STATUSES),
    type: csv(ALERT_TYPES),
    severity: csv(ALERT_SEVERITIES),
    unit: z.string().regex(UNIT_ID_RE).optional(),
    hours: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 31)
      .optional(),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  }),
)
export type ListAlertsQuery = z.infer<typeof listAlertsQuery>

/** Batas baris Excel. Lebih dari ini, catatan di file menyebut yang terpotong. */
export const EXPORT_MAX = 5000
/** Kotak cari halaman alert, cuma untuk export (di layar disaring di browser). */
export const alertSearch = z.string().trim().max(100).default('')

/** Filter Terbuka: alert yang belum selesai selalu tampil, berapa lama pun umurnya (tidak ikut periode). */
export const onlyOpen = (q: Pick<ListAlertsQuery, 'status'>) =>
  q.status.length > 0 && q.status.every((s) => s === 'open' || s === 'acknowledged' || s === 'in_progress')

/** Jendela created_at daftar alert. */
export function alertWindow(q: ListAlertsQuery, now: Date): { from: Date; to: Date } {
  if (q.hours != null) return { from: new Date(now.getTime() - q.hours * 3_600_000), to: now }
  const { from, to } = resolvePeriod(q, now)
  return { from, to }
}

export const alertActionSchema = z.object({
  note: z.string().trim().max(500).optional(),
  /** penugasan: nama tim / unit (mis. LV-02) */
  assignee: z.string().trim().max(80).optional(),
})
export type AlertAction = z.infer<typeof alertActionSchema>

export const alertIdSchema = z.coerce.number().int().positive()

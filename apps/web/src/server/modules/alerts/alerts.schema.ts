import { ALERT_SEVERITIES, ALERT_TYPES } from '@fms/shared'
import { z } from 'zod'

const csv = <T extends string>(values: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(values as unknown as [T, ...T[]])))

export const ALERT_STATUSES = ['open', 'acknowledged', 'in_progress', 'resolved', 'dismissed'] as const

export const listAlertsQuery = z.object({
  status: csv(ALERT_STATUSES),
  type: csv(ALERT_TYPES),
  severity: csv(ALERT_SEVERITIES),
  unit: z
    .string()
    .regex(/^[A-Z]{2}-\d{2,3}$/)
    .optional(),
  /** periode jam ke belakang (default 24) */
  hours: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 31)
    .default(24),
  limit: z.coerce.number().int().min(1).max(500).default(200),
})
export type ListAlertsQuery = z.infer<typeof listAlertsQuery>

export const alertActionSchema = z.object({
  note: z.string().trim().max(500).optional(),
  /** penugasan: nama tim / unit (mis. LV-02) */
  assignee: z.string().trim().max(80).optional(),
})
export type AlertAction = z.infer<typeof alertActionSchema>

export const alertIdSchema = z.coerce.number().int().positive()

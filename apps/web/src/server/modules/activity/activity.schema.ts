import { z } from 'zod'
import { ACTIVITY_FILTERS } from '@/lib/activity'
import { limitCustomRange, periodFields } from '../reports/period'

/** Baris per halaman di layar ("Muat lebih banyak" menambah sebanyak ini). */
export const PAGE_SIZE = 100
/** Batas baris tampil di layar dan di Excel (log 30 hari demo sekitar 1.000 baris). */
export const MAX_ROWS = 5000

export const activityQuery = limitCustomRange(
  periodFields.extend({
    kind: z.enum(ACTIVITY_FILTERS).default('all'),
    user: z
      .string()
      .trim()
      .max(64)
      .regex(/^[A-Za-z0-9._-]*$/)
      .optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_ROWS).default(PAGE_SIZE),
  }),
)
export type ActivityQuery = z.infer<typeof activityQuery>

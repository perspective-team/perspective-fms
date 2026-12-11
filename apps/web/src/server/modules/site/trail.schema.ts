import { z } from 'zod'
import { fleetIdSchema } from '../dispatch/dispatch.schema'

/** Jendela jejak yang boleh diminta (jam): 1, 8, 24 jam, 3 hari, 7 hari. */
export const TRAIL_HOURS = [1, 8, 24, 72, 168] as const
export type TrailWindow = (typeof TRAIL_HOURS)[number]

/** Query `GET /api/site/trail`: jendela ke belakang dari jam site, fleet opsional. */
export const trailQuerySchema = z.object({
  hours: z.coerce
    .number()
    .refine(
      (h) => (TRAIL_HOURS as readonly number[]).includes(h),
      'Jendela jejak harus 1, 8, 24, 72, atau 168 jam',
    )
    .transform((h) => h as TrailWindow),
  fleetId: fleetIdSchema.optional(),
})

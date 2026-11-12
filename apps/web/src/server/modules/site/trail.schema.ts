import { z } from 'zod'
import { fleetIdSchema } from '../dispatch/dispatch.schema'

/** Query `GET /api/site/trail`: jendela 1, 8, atau 24 jam ke belakang dari jam site, fleet opsional. */
export const trailQuerySchema = z.object({
  hours: z.coerce
    .number()
    .refine((h) => h === 1 || h === 8 || h === 24, 'Jendela jejak harus 1, 8, atau 24 jam')
    .transform((h) => h as 1 | 8 | 24),
  fleetId: fleetIdSchema.optional(),
})

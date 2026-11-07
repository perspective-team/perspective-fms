import { z } from 'zod'
import { unitIdSchema } from '../dispatch/dispatch.schema'

export const replacementsQuerySchema = z.object({ unitId: unitIdSchema })

export const replaceSchema = z.object({ brokenUnitId: unitIdSchema, replacementUnitId: unitIdSchema })
export type ReplaceInput = z.infer<typeof replaceSchema>

export const returnLoaderSchema = z.object({ breakdownId: z.number().int().positive() })

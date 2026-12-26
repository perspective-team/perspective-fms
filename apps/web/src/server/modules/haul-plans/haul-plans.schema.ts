import { HAUL_GROUPS, haulPlanValuesSchema } from '@fms/shared'
import { z } from 'zod'

export const haulGroupSchema = z.enum(HAUL_GROUPS)

export const importHaulPlansSchema = z.object({
  group: haulGroupSchema,
  plans: z
    .array(haulPlanValuesSchema)
    .min(1, 'Tidak ada plan untuk diimport.')
    .max(200)
    .refine((l) => new Set(l.map((p) => p.month)).size === l.length, 'Ada bulan yang dobel.'),
})
export type ImportHaulPlansInput = z.infer<typeof importHaulPlansSchema>

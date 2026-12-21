import { z } from 'zod'
import { siteLat, siteLon } from '../../site-bounds'

const label = z.string().trim().min(1).max(30)

export const createStaSchema = z.object({
  lon: siteLon,
  lat: siteLat,
  label: label.optional(),
})
export type CreateStaInput = z.infer<typeof createStaSchema>

export const updateStaSchema = z
  .object({ label, isActive: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Tidak ada yang diubah')
export type UpdateStaInput = z.infer<typeof updateStaSchema>

export const staIdSchema = z.string().regex(/^STA-\d{4}$/, 'ID STA tidak valid')

import { z } from 'zod'

const label = z.string().trim().min(1).max(30)

export const createStaSchema = z.object({
  lon: z.number().min(116.81).max(116.89),
  lat: z.number().min(-0.65).max(-0.59),
  label: label.optional(),
})
export type CreateStaInput = z.infer<typeof createStaSchema>

export const updateStaSchema = z
  .object({ label, isActive: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Tidak ada yang diubah')
export type UpdateStaInput = z.infer<typeof updateStaSchema>

export const staIdSchema = z.string().regex(/^STA-\d{4}$/, 'ID STA tidak valid')

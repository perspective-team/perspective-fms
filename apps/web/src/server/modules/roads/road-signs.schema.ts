import { SIGN_TYPES } from '@fms/shared'
import { z } from 'zod'

const label = z.string().trim().min(1).max(40)
const limit = z.number().int().min(5).max(80)
const direction = z.enum(['forward', 'reverse', 'both'])

/** Aturan per jenis (batas butuh angka, teks butuh isi) dicek di service supaya kodenya jelas. */
export const createSignSchema = z.object({
  lon: z.number().min(116.81).max(116.89),
  lat: z.number().min(-0.65).max(-0.59),
  signType: z.enum(SIGN_TYPES),
  speedLimitKmh: limit.optional(),
  label: label.optional(),
  direction: direction.default('both'),
})
export type CreateSignInput = z.input<typeof createSignSchema>

export const updateSignSchema = z
  .object({
    signType: z.enum(SIGN_TYPES),
    speedLimitKmh: limit.nullable(),
    label: label.nullable(),
    direction,
    isActive: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Tidak ada yang diubah')
export type UpdateSignInput = z.infer<typeof updateSignSchema>

export const signIdSchema = z.string().regex(/^RS-\d{4}$/, 'ID rambu tidak valid')

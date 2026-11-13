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

/** Sistem koordinat file DXF yang boleh dipilih (UTM 50S default site, tetangganya). */
export const DXF_EPSG = [32750, 32749, 32650, 32651] as const
export const epsgSchema = z.coerce
  .number()
  .int()
  .refine((n) => (DXF_EPSG as readonly number[]).includes(n), 'Sistem koordinat tidak didukung')
  .default(32750)

/** Baris pratinjau yang disimpan. Server memeriksa ulang aturan rambu dan menempel ulang ke jalan (30 m). */
export const importSchema = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(['sign', 'sta']),
        block: z.string().max(120).nullable(),
        signType: z.enum(SIGN_TYPES).optional(),
        speedLimitKmh: z.number().int().optional(),
        label: z.string().trim().max(40).optional(),
        lon: z.number().min(116.81).max(116.89),
        lat: z.number().min(-0.65).max(-0.59),
      }),
    )
    .min(1)
    .max(500),
})
export type ImportInput = z.infer<typeof importSchema>

export const signIdSchema = z.string().regex(/^RS-\d{4}$/, 'ID rambu tidak valid')

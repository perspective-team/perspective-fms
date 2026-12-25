import { HAUL_TYPES } from '@fms/shared'
import { z } from 'zod'
import { IMPORT_MAX_MONTHS, MAX_TON, round2 } from './haul-plan-import'

export const haulTypeSchema = z.enum(HAUL_TYPES)

export const haulPlanQuery = z.object({
  type: haulTypeSchema,
  /** kosong = tahun produksi berjalan */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
})

const ton = z.number().min(0.01).max(MAX_TON).transform(round2)

/** Baris pratinjau yang baru atau berubah, dikirim balik untuk disimpan. */
export const saveHaulPlanSchema = z.object({
  haulType: haulTypeSchema,
  items: z
    .array(
      z.object({
        month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Bulan tidak valid'),
        planTon: ton,
        reportedTon: ton.nullable(),
      }),
    )
    .min(1, 'Tidak ada bulan untuk disimpan.')
    .max(IMPORT_MAX_MONTHS)
    .refine((v) => new Set(v.map((i) => i.month)).size === v.length, 'Bulan yang sama dikirim dua kali.'),
})
export type SaveHaulPlanInput = z.infer<typeof saveHaulPlanSchema>

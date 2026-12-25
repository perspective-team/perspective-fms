import { z } from 'zod'

/** Alasan bebas yang wajib diisi untuk setiap perubahan dari control room. */
export const reasonText = z.string().trim().min(3, 'Tulis alasannya, minimal 3 huruf').max(200)

/** Breakdown tidak di sini: lewat laporan breakdown (`POST /api/breakdowns`). */
export const setStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('operating'), note: reasonText }),
  z.object({
    status: z.enum(['standby', 'delay']),
    reasonCode: z.string().regex(/^[A-Z]\d{2}$/, 'Pilih alasannya dulu'),
    note: z.string().trim().max(200).optional(),
  }),
])
export type SetStatusInput = z.infer<typeof setStatusSchema>

export const setOperatorSchema = z.object({ operatorId: z.string().min(1).max(20), reason: reasonText })
export type SetOperatorInput = z.infer<typeof setOperatorSchema>

export const setHmSchema = z.object({ hm: z.number().min(0).max(999_999.9), reason: reasonText })
export type SetHmInput = z.infer<typeof setHmSchema>

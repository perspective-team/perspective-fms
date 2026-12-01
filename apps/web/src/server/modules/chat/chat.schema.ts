import { UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'

export const conversationIdSchema = z
  .string()
  .regex(
    new RegExp(`^(unit:${UNIT_ID_RE.source.slice(1, -1)}|broadcast:(all|F\\d{1,3}))$`),
    'Percakapan tidak dikenal',
  )

const body = z
  .string()
  .trim()
  .min(1, 'Pesan masih kosong')
  .max(500, 'Pesan terlalu panjang, maksimal 500 karakter')
  .refine((v) => !/[{}]/.test(v), 'Masih ada isian template yang belum diganti, contoh {loader}')

export const sendMessageSchema = z.object({
  body,
  quickCode: z
    .string()
    .regex(/^[A-Z]{1,2}\d{2}$/)
    .nullable()
    .optional(),
  /** kunci idempoten dari klien: kirim ulang dengan id sama = pesan yang sama, tidak dipublish lagi */
  clientId: z
    .string()
    .regex(/^[\w-]{8,64}$/)
    .optional(),
})
export type SendMessageInput = z.infer<typeof sendMessageSchema>

export const broadcastSchema = sendMessageSchema.extend({
  target: z.union([z.literal('all'), z.string().regex(/^F\d{1,3}$/)]),
})
export type BroadcastInput = z.infer<typeof broadcastSchema>

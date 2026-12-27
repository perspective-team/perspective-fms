import { OPERATOR_ID_RE, UNIT_ID_RE, UNIT_STATUSES } from '@fms/shared'
import { z } from 'zod'
import type { FitAnswers } from '@/lib/fit-check'
import { sendMessageSchema } from '../chat/chat.schema'

const unitId = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')

export const loginSchema = z.object({
  unitId,
  operatorId: z.string().regex(OPERATOR_ID_RE, 'Operator tidak valid'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN berupa 4 sampai 6 angka'),
})

/** kunci item template P2H (`a01`, `i12`); cocok atau tidaknya dengan template unit dicek di service */
const p2hKey = z.string().regex(/^[a-z0-9_]{1,16}$/, 'Poin P2H tidak valid')

export const p2hSchema = z.object({
  /** semua poin template unit wajib dijawab: true = aman, false = tidak aman (X) */
  items: z.record(p2hKey, z.boolean()),
  /** alasan per poin X, wajib untuk setiap poin false (dicek di service) */
  reasons: z.partialRecord(p2hKey, z.string().trim().max(200)).default({}),
  /**
   * HM awal (jam) dari isian operator. Kolomnya sudah terisi HM sistem (`state.p2h.lastHm`), operator cukup
   * mengganti kalau HM meter berbeda (Abel 16 Des). Kosong = pakai HM sistem.
   */
  hm: z.number().nonnegative().max(999_999.9).optional(),
  note: z.string().trim().max(300).optional(),
})

/** form bugar selamat: semua pertanyaan wajib dijawab, pernyataan jujur wajib dicentang */
export const fitCheckSchema = z.object({
  answers: z.object({
    slept6h: z.boolean(),
    medication: z.boolean(),
    problem: z.boolean(),
    ready: z.boolean(),
  }) satisfies z.ZodType<FitAnswers>,
  honest: z.literal(true, { error: 'Centang "Saya menjawab dengan jujur" dulu' }),
})

/** Shift selesai. Isi boleh kosong (`{}`): HM akhir diambil sistem. */
export const shiftEndSchema = z.object({
  /** HM akhir (jam) dari isian operator, kolom sudah terisi HM sistem (`summary.hmEnd`) */
  hm: z.number().nonnegative().max(999_999.9).optional(),
  /** operator sudah melihat peringatan selisih HM besar dan tetap mau menutup sesi */
  confirmLargeGap: z.boolean().default(false),
})

/** kunci idempoten dari klien, sama aturannya dengan pesan chat */
const clientId = z.string().regex(/^[\w-]{8,64}$/)

export const statusSchema = z.object({
  status: z
    .enum(UNIT_STATUSES)
    .refine((s) => s !== 'offline' && s !== 'breakdown', 'Status ini tidak bisa dipilih dari tablet'),
  reasonCode: z
    .string()
    .regex(/^[SDMFRP]\d{2}$/)
    .nullable(),
  clientId: clientId.optional(),
})

export const tabletBreakdownSchema = z.object({
  categoryCode: z.string().regex(/^B\d{2}$/),
  note: z.string().trim().max(500).optional(),
  clientId: clientId.optional(),
})

const syncBase = {
  clientId,
  sessionId: z.number().int().positive(),
  unitId,
  /** jam operator menekan tombol (jam site di tablet); server membatasinya antara jam login dan sekarang */
  at: z.iso.datetime({ offset: true }),
}

/** Satu kiriman tertunda. Pesan cuma pesan cepat: teks ketikan butuh speed yang pasti. */
export const syncItemSchema = z.discriminatedUnion('kind', [
  z.object({ ...syncBase, kind: z.literal('status'), payload: statusSchema.omit({ clientId: true }) }),
  z.object({
    ...syncBase,
    kind: z.literal('breakdown'),
    payload: tabletBreakdownSchema.omit({ clientId: true }),
  }),
  z.object({
    ...syncBase,
    kind: z.literal('message'),
    payload: sendMessageSchema.omit({ clientId: true }).extend({
      quickCode: z.string().regex(/^[A-Z]{1,2}\d{2}$/),
    }),
  }),
])
export type SyncItem = z.infer<typeof syncItemSchema>

/** Isi tiap kiriman dicek satu-satu di service: satu yang rusak tidak menahan yang lain. */
export const syncSchema = z.object({
  items: z.array(z.looseObject({ clientId })).min(1).max(100),
})

export { unitId as tabletUnitIdSchema }

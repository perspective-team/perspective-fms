import { OPERATOR_ID_RE, UNIT_ID_RE, UNIT_STATUSES } from '@fms/shared'
import { z } from 'zod'
import type { FitAnswers } from '@/lib/fit-check'
import { P2H_ITEM_KEYS } from '@/lib/p2h'

const unitId = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')

export const loginSchema = z.object({
  unitId,
  operatorId: z.string().regex(OPERATOR_ID_RE, 'Operator tidak valid'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN berupa 4 sampai 6 angka'),
})

export const p2hSchema = z.object({
  /** semua poin formulir A dan B wajib dijawab: true = aman, false = tidak aman (X) */
  items: z.record(z.enum(P2H_ITEM_KEYS), z.boolean()),
  /** alasan per poin X, wajib untuk setiap poin false (dicek di service) */
  reasons: z.partialRecord(z.enum(P2H_ITEM_KEYS), z.string().trim().max(200)).default({}),
  /** horse meter awal (jam) yang dibaca operator dari HM meter unit */
  hm: z.number({ error: 'Isi horse meter awal dulu' }).nonnegative().max(999_999.9),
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

export const shiftEndSchema = z.object({
  /** horse meter akhir (jam) yang dibaca operator dari HM meter unit */
  hm: z.number({ error: 'Isi horse meter akhir dulu' }).nonnegative().max(999_999.9),
  /** operator sudah melihat peringatan selisih HM besar dan tetap mau menutup sesi */
  confirmLargeGap: z.boolean().default(false),
})

export const statusSchema = z.object({
  status: z
    .enum(UNIT_STATUSES)
    .refine((s) => s !== 'offline' && s !== 'breakdown', 'Status ini tidak bisa dipilih dari tablet'),
  reasonCode: z
    .string()
    .regex(/^[SDMFRP]\d{2}$/)
    .nullable(),
})

export const tabletBreakdownSchema = z.object({
  categoryCode: z.string().regex(/^B\d{2}$/),
  note: z.string().trim().max(500).optional(),
})

export { unitId as tabletUnitIdSchema }

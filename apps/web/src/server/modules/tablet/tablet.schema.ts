import { OPERATOR_ID_RE, UNIT_ID_RE, UNIT_STATUSES } from '@fms/shared'
import { z } from 'zod'
import type { FitAnswers } from '@/lib/fit-check'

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

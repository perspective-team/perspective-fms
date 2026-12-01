import { UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'

export const unitIdSchema = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')

export const createBreakdownSchema = z.object({
  unitId: unitIdSchema,
  categoryCode: z.string().regex(/^B\d{2}$/, 'Kategori breakdown tidak valid'),
  note: z.string().trim().max(500).optional(),
})
export type CreateBreakdownInput = z.infer<typeof createBreakdownSchema>

const hmValue = z.number().min(0).max(999_999.9)

export const updateBreakdownSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('acknowledge') }),
  z.object({ action: z.literal('dispatch'), assignee: z.string().trim().min(1).max(80) }),
  z.object({ action: z.literal('start_repair') }),
  z.object({ action: z.literal('resolve'), note: z.string().trim().max(500).optional() }),
  /** estimasi unit ready dari dispatcher setelah info mekanik (bukan tahap, status tidak berubah) */
  z.object({ action: z.literal('set_eta'), etaAt: z.iso.datetime({ offset: true }) }),
  /** kategori dipilih/dikoreksi dispatcher atau mekanik (laporan tablet masuk sebagai B09 Lainnya), boleh setelah selesai */
  z.object({
    action: z.literal('set_category'),
    categoryCode: z.string().regex(/^B\d{2}$/, 'Kategori breakdown tidak valid'),
  }),
  /** HM lapor/selesai diisi atau dikoreksi manual (unit tanpa HM otomatis); HM selesai cuma setelah selesai */
  z.object({
    action: z.literal('set_hm'),
    hmAtReport: hmValue.nullable(),
    hmAtResolve: hmValue.nullable().optional(),
  }),
])
export type UpdateBreakdownInput = z.infer<typeof updateBreakdownSchema>

export const breakdownIdSchema = z.coerce.number().int().positive()

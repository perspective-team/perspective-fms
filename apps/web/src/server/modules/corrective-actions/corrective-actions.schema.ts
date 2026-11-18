import { z } from 'zod'
import { limitCustomRange, periodFields } from '../reports/period'

export const ACTION_STATUSES = ['open', 'in_progress', 'done'] as const
export type ActionStatus = (typeof ACTION_STATUSES)[number]

/** Kunci kendala pareto: `dc:<kode delay>` atau `bd:<kode kategori breakdown>`. */
export const problemKey = z.string().regex(/^(dc|bd):[A-Z0-9]{2,8}$/, 'Kendala tidak dikenal')

const title = z.string().trim().min(3, 'Judul minimal 3 huruf').max(120, 'Judul maksimal 120 huruf')
const description = z.string().trim().max(1000, 'Deskripsi maksimal 1000 huruf')
const pic = z.string().trim().min(2, 'PIC minimal 2 huruf').max(80, 'PIC maksimal 80 huruf')
const dueDate = z.iso.date('Tanggal jatuh tempo tidak valid')

/** Buat tindakan: periode Ringkasan yang sedang dilihat jadi dasar baseline (dihitung di server). */
export const actionCreateSchema = limitCustomRange(
  periodFields.extend({
    problemKey,
    title,
    description: description.optional(),
    pic,
    dueDate,
  }),
)
export type ActionCreateInput = z.infer<typeof actionCreateSchema>

export const actionPatchSchema = z
  .object({ title, description, pic, dueDate, status: z.enum(ACTION_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada yang diubah')
export type ActionPatchInput = z.infer<typeof actionPatchSchema>

export const actionIdParam = z.coerce.number().int().positive()

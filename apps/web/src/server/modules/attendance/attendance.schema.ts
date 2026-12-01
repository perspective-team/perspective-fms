import { SHIFT_CODES } from '@fms/shared'
import { z } from 'zod'

/** Tanggal + shift dikirim berdua atau tidak sama sekali (kosong = shift berjalan). */
export const attendanceQuery = z
  .object({
    date: z.iso.date({ message: 'Tanggal tidak valid. Pilih tanggal dari kalender.' }).optional(),
    shift: z.enum(SHIFT_CODES).optional(),
  })
  .refine((q) => (q.date === undefined) === (q.shift === undefined), {
    message: 'Pilih tanggal dan shift sekaligus.',
  })
export type AttendanceQuery = z.infer<typeof attendanceQuery>

export const exportQuery = z.object({
  date: z.iso.date({ message: 'Tanggal tidak valid. Pilih tanggal dari kalender.' }),
})

export const operatorIdParam = z.string().regex(/^[A-Z]{3}-W?\d{2,4}$/, 'Kode operator tidak valid')

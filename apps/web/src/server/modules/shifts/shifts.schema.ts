import { z } from 'zod'

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM, contoh 06:00.')

export const shiftChangeSchema = z.object({
  dsStart: clock,
  nsStart: clock,
  dsIshomaStart: clock,
  nsIshomaStart: clock,
})

export type ShiftChangeBody = z.infer<typeof shiftChangeSchema>

/**
 * `expectTransitionStart` = mulai shift transisi di pratinjau; beda dengan hitungan saat simpan = 409.
 * `expectScheduledId` = id perubahan terjadwal yang dilihat user (null = tidak ada); beda = 409 (#45).
 */
export const saveShiftChangeSchema = shiftChangeSchema.extend({
  expectTransitionStart: z.iso.datetime({ offset: true }),
  expectScheduledId: z.number().int().positive().nullable(),
})

export type SaveShiftChangeInput = z.infer<typeof saveShiftChangeSchema>

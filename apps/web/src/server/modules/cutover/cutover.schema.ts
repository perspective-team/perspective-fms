import { z } from 'zod'
import { reasonText } from '../unit-control/unit-control.schema'
import { idSchema } from '../units/units-export'

const shift = {
  shiftDate: z.iso.date(),
  shiftCode: z.enum(['DS', 'NS']),
}
export const shiftSchema = z.object(shift)
export type ShiftKey = z.infer<typeof shiftSchema>
export const unitShiftSchema = shiftSchema.extend({ unitId: idSchema })

export const reopenSchema = shiftSchema.extend({ reason: reasonText })

const base = { ...shift, reason: reasonText }
const id = z.number().int().positive()
const instant = z.iso.datetime({ offset: true })
const hm = z.number().min(0).max(999_999.9).nullable()
const trip = {
  operatorId: z.string().min(1).nullable(),
  materialCode: z.string().min(1),
  payload: z.number().positive('Isi payload lebih dari 0').max(1000),
  loadGeofenceId: z.string().min(1).nullable(),
  dumpGeofenceId: z.string().min(1).nullable(),
}

/** Satu koreksi data shift. Semuanya wajib beralasan dan ditolak kalau shift sudah ditutup. */
export const correctionSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('cycle_edit'), id, ...trip }),
  z.object({ ...base, type: z.literal('cycle_add'), unitId: idSchema, dumpEndAt: instant, ...trip }),
  z.object({ ...base, type: z.literal('cycle_void'), id }),
  z.object({ ...base, type: z.literal('cycle_accept'), id }),
  z.object({ ...base, type: z.literal('fuel'), unitId: idSchema, liters: z.number().min(0).max(50_000) }),
  z.object({ ...base, type: z.literal('session_hm'), id, hmLogin: hm, hmLogout: hm }),
  z.object({
    ...base,
    type: z.literal('status'),
    unitId: idSchema,
    from: instant,
    to: instant,
    status: z.enum(['operating', 'delay', 'standby', 'breakdown']),
    reasonCode: z.string().min(1).nullable(),
  }),
])
export type Correction = z.infer<typeof correctionSchema>
export type CorrectionOf<T extends Correction['type']> = Extract<Correction, { type: T }>

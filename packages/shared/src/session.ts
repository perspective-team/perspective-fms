import { z } from 'zod'
import { UNIT_STATUSES } from './domain-enums'

/** Jenis unit untuk ringkasan sesi: hauler = dump truck, loader = excavator, support = sisanya. */
export const SESSION_UNIT_KINDS = ['hauler', 'loader', 'support'] as const
export type SessionUnitKind = (typeof SESSION_UNIT_KINDS)[number]

/**
 * Ringkasan sesi operator, dihitung saat sesi ditutup dan disimpan di `operator_session.summary`.
 * `cycles` dan `production` null untuk unit support (ritase tidak ditampilkan).
 */
export const sessionSummarySchema = z.object({
  workSeconds: z.number().nonnegative(),
  statusSeconds: z.partialRecord(z.enum(UNIT_STATUSES), z.number().nonnegative()),
  cycles: z.number().int().nonnegative().nullable(),
  production: z.array(z.object({ material: z.string(), qty: z.number(), unit: z.string() })).nullable(),
  unitKind: z.enum(SESSION_UNIT_KINDS),
  hmStart: z.number().nullable(),
  hmEnd: z.number().nullable(),
})

export type SessionSummary = z.infer<typeof sessionSummarySchema>

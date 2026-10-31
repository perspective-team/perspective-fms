import { UNIT_STATUSES } from '@fms/shared'
import { z } from 'zod'

const unitId = z.string().regex(/^[A-Z]{2}-\d{2,3}$/, 'Kode unit tidak valid')

export const loginSchema = z.object({
  unitId,
  operatorId: z.string().regex(/^(OPR-\d{4}|STF-\d{2})$/, 'Operator tidak valid'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN berupa 4 sampai 6 angka'),
})

export const P2H_ITEMS = ['ban', 'rem', 'lampu', 'oli', 'apar', 'sabuk', 'klakson', 'kaca'] as const

export const p2hSchema = z.object({
  items: z.record(z.enum(P2H_ITEMS), z.boolean()),
  note: z.string().trim().max(300).optional(),
})

export const statusSchema = z.object({
  status: z
    .enum(UNIT_STATUSES)
    .refine((s) => s !== 'offline' && s !== 'breakdown', 'Status ini tidak bisa dipilih dari tablet'),
  reasonCode: z
    .string()
    .regex(/^[SDM]\d{2}$/)
    .nullable(),
})

export const tabletBreakdownSchema = z.object({
  categoryCode: z.string().regex(/^B\d{2}$/),
  note: z.string().trim().max(500).optional(),
})

export { unitId as tabletUnitIdSchema }

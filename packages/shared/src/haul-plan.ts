import { z } from 'zod'
import { HAUL_GROUPS } from './domain-enums'

const n = z.number().min(0).max(1e11)
const opt = n.nullable()

/** Plan satu bulan satu kelompok hauling. Dipakai file profil, import Excel, dan API. */
export const haulPlanValuesSchema = z.object({
  /** `YYYY-MM` */
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
  productionTon: n,
  /** aktual sebulan menurut Excel klien, bukan hitungan FMS */
  reportedTon: opt.default(null),
  distanceM: opt,
  fuelL: opt,
  /** liter per ton km */
  fuelRatio: opt,
  ewhH: opt,
  /** jumlah unit (bukan persen), sesuai file klien */
  paUnits: opt,
  uaUnits: opt,
  rainH: opt,
  fogH: opt,
  slipperyH: opt,
})
export type HaulPlanValues = z.infer<typeof haulPlanValuesSchema>

export const haulPlanSchema = haulPlanValuesSchema.extend({ group: z.enum(HAUL_GROUPS) })
export type HaulPlan = z.infer<typeof haulPlanSchema>

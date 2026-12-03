/**
 * Master material (tab Material di Master Data): jenis, satuan, warna grafik, payload per model truk.
 * Skema Zod dipakai server (API) dan klien (form) supaya aturannya satu.
 */
import { z } from 'zod'

export const MATERIAL_KINDS = ['waste', 'product'] as const
export type MaterialKind = (typeof MATERIAL_KINDS)[number]

export const MATERIAL_UNITS = ['BCM', 'TON', 'WMT'] as const
export type MaterialUnit = (typeof MATERIAL_UNITS)[number]

/** Kunci palet token grafik (`--chart-1` dst.), bukan hex bebas. */
export const MATERIAL_COLORS = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6'] as const
export type MaterialColor = (typeof MATERIAL_COLORS)[number]

export const MATERIAL_CODE_RE = /^[A-Z][A-Z0-9_]{1,9}$/

/** Waste (tanah penutup) BCM atau ton, product (hasil tambang) ton atau WMT. WMT khusus product (bijih basah). */
export const UNITS_BY_KIND: Record<MaterialKind, readonly MaterialUnit[]> = {
  waste: ['BCM', 'TON'],
  product: ['TON', 'WMT'],
}

export function unitAllowed(kind: MaterialKind, unit: MaterialUnit): boolean {
  return UNITS_BY_KIND[kind].includes(unit)
}

/** Pesan validasi material (Bahasa Indonesia, terjemahan EN di kamus web). */
export const MATERIAL_MSG = {
  code: 'Kode 2 sampai 10 karakter: huruf besar, angka, atau garis bawah, diawali huruf.',
  name: 'Nama 2 sampai 60 karakter.',
  unitKind: 'Waste pakai BCM atau TON. Product pakai TON atau WMT.',
  payload: 'Payload harus lebih dari 0 dan maksimal 500.',
  density: 'Densitas harus lebih dari 0 dan maksimal 10 t/BCM.',
  modelDup: 'Model truk muncul dua kali di tabel payload.',
  empty: 'Tidak ada yang diubah.',
} as const

export const materialCodeSchema = z.string().trim().toUpperCase().regex(MATERIAL_CODE_RE, MATERIAL_MSG.code)

const nameSchema = z.string().trim().min(2, MATERIAL_MSG.name).max(60, MATERIAL_MSG.name)
const densitySchema = z
  .number(MATERIAL_MSG.density)
  .positive(MATERIAL_MSG.density)
  .max(10, MATERIAL_MSG.density)
  .nullable()
const payloadsSchema = z
  .array(
    z.object({
      modelId: z.string().min(1),
      payload: z.number(MATERIAL_MSG.payload).positive(MATERIAL_MSG.payload).max(500, MATERIAL_MSG.payload),
    }),
  )
  .refine((list) => new Set(list.map((p) => p.modelId)).size === list.length, MATERIAL_MSG.modelDup)

const fields = {
  name: nameSchema,
  kind: z.enum(MATERIAL_KINDS),
  unit: z.enum(MATERIAL_UNITS),
  densityTPerBcm: densitySchema,
  color: z.enum(MATERIAL_COLORS),
  sort: z.number().int().min(0).max(999),
  isActive: z.boolean(),
  payloads: payloadsSchema,
}

export const materialCreateSchema = z
  .object({
    code: materialCodeSchema,
    ...fields,
    densityTPerBcm: densitySchema.default(null),
    isActive: fields.isActive.default(true),
    payloads: payloadsSchema.default([]),
  })
  .superRefine((v, ctx) => {
    if (!unitAllowed(v.kind, v.unit))
      ctx.addIssue({ code: 'custom', path: ['unit'], message: MATERIAL_MSG.unitKind })
  })
export type MaterialCreateInput = z.infer<typeof materialCreateSchema>

/** Ubah sebagian; kecocokan jenis/satuan dicek service pada baris gabungan (lama + patch). */
export const materialPatchSchema = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, MATERIAL_MSG.empty)
export type MaterialPatchInput = z.infer<typeof materialPatchSchema>

/** Pemakaian material. `targets` = baris shift_target + 1 kalau kodenya ada di override Pengaturan. */
export type MaterialUsage = {
  fleets: number
  activeFleetIds: string[]
  geofences: number
  cycles: number
  cycles30d: number
  targets: number
}

export type MaterialDto = {
  code: string
  name: string
  kind: MaterialKind
  unit: MaterialUnit
  densityTPerBcm: number | null
  color: MaterialColor
  sort: number
  isActive: boolean
  updatedAt: string | null
  updatedBy: string | null
  payloads: { modelId: string; payload: number }[]
  usage: MaterialUsage
}

export type TruckModelLite = { id: string; brand: string; model: string }

export type MaterialsResponse = { materials: MaterialDto[]; truckModels: TruckModelLite[] }

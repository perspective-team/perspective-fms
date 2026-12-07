import { WAYPOINT_COLORS } from '@fms/shared'
import { z } from 'zod'

export const ROAD_KINDS = ['haul', 'rim', 'ramp', 'dump_ramp', 'access'] as const

// batas site (site-meta.json bounds) + sedikit kelonggaran, sama dengan geofence
const lon = z.number().min(116.81).max(116.89)
const lat = z.number().min(-0.65).max(-0.59)

export const createRoadSchema = z.object({
  roadCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(
      z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,15}$/, 'Kode road 2 sampai 16 huruf/angka/strip, mis. JC-01'),
    ),
  roadName: z.string().trim().min(1).max(60),
  kind: z.enum(ROAD_KINDS).default('access'),
  speedLimitKmh: z.number().int().min(5).max(80).default(20),
  widthM: z.number().int().min(4).max(60).default(15),
  twoWay: z.boolean().default(true),
  coordinates: z
    .array(z.tuple([lon, lat]))
    .min(2)
    .max(200),
})
export type CreateRoadInput = z.infer<typeof createRoadSchema>

export const updateRoadSchema = z
  .object({
    roadName: z.string().trim().min(1).max(60),
    kind: z.enum(ROAD_KINDS),
    speedLimitKmh: z.number().int().min(5).max(80),
    widthM: z.number().int().min(4).max(60),
    twoWay: z.boolean(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Tidak ada yang diubah')
export type UpdateRoadInput = z.infer<typeof updateRoadSchema>

export const roadIdSchema = z.string().regex(/^E[\w-]{1,10}$/, 'ID ruas tidak valid')
export const nodeIdSchema = z.string().regex(/^[A-Z0-9_-]{1,20}$/, 'ID simpul tidak valid')

/**
 * Way point digeser di Site Editor: titik baru, dan konfirmasi kalau rute fleet aktif ikut dihitung ulang.
 * `color` = nama token dari `WAYPOINT_COLORS`, null mengembalikan ke warna bawaan.
 */
export const moveNodeSchema = z.object({
  lon,
  lat,
  color: z.enum(WAYPOINT_COLORS).nullable().optional(),
  confirmRouteChange: z.boolean().optional(),
})
export type MoveNodeInput = z.infer<typeof moveNodeSchema>

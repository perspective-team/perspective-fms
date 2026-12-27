import { WAYPOINT_COLORS } from '@fms/shared'
import { z } from 'zod'
import { siteLat, siteLon } from '../../site-bounds'

export const ROAD_KINDS = ['haul', 'rim', 'ramp', 'dump_ramp', 'access'] as const

// batas site (site-meta.json bounds) + sedikit kelonggaran, sama dengan geofence
const lon = siteLon
const lat = siteLat

export const createRoadSchema = z.object({
  roadCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(
      z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,15}$/, 'Kode jalan 2 sampai 16 huruf/angka/strip, mis. JC-01'),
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
    /** engsel road digeser/dihapus di Site Editor: garis baru, ujungnya tetap dikunci ke simpulnya oleh server */
    coordinates: z
      .array(z.tuple([lon, lat]))
      .min(2)
      .max(2000),
    /** rute fleet aktif lewat ruas ini ikut dihitung ulang: wajib true (kalau tidak 409) */
    confirmRouteChange: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).some((k) => k !== 'confirmRouteChange'), 'Tidak ada yang diubah')
export type UpdateRoadInput = z.infer<typeof updateRoadSchema>

export const roadIdSchema = z.string().regex(/^E[\w-]{1,10}$/, 'ID ruas tidak valid')
export const nodeIdSchema = z.string().regex(/^[A-Z0-9_-]{1,20}$/, 'ID simpul tidak valid')

/**
 * Way point diubah di Site Editor: geser (lon + lat), ganti warna, atau dua-duanya, plus konfirmasi kalau rute
 * fleet aktif ikut dihitung ulang. `color` = nama token dari `WAYPOINT_COLORS`, null mengembalikan ke warna bawaan.
 */
export const moveNodeSchema = z
  .object({
    lon: lon.optional(),
    lat: lat.optional(),
    color: z.enum(WAYPOINT_COLORS).nullable().optional(),
    confirmRouteChange: z.boolean().optional(),
  })
  .refine((p) => (p.lon === undefined) === (p.lat === undefined), 'Isi lon dan lat sekaligus')
  .refine((p) => p.lon !== undefined || p.color !== undefined, 'Tidak ada yang diubah')
export type MoveNodeInput = z.infer<typeof moveNodeSchema>

/** Way point baru: titik di atas ruas aktif (ruas dipecah di situ), warna opsional. */
export const createNodeSchema = z.object({
  lon,
  lat,
  color: z.enum(WAYPOINT_COLORS).nullable().optional(),
})
export type CreateNodeInput = z.infer<typeof createNodeSchema>

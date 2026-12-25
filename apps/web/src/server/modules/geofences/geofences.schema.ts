import { URGENT_TARGET_UNITS } from '@fms/domain'
import { HAUL_TYPES, UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'
import { siteLat, siteLon } from '../../site-bounds'

export const GEOFENCE_TYPES = [
  'loading',
  'dumping',
  'checkpoint',
  'speed_zone',
  'restricted',
  'facility',
  'destination',
] as const

/** Prefix ID per tipe, sama dengan seed (`GF-LZ-01`, `GF-RZ-BLAST`, ...). Destination: `GF-DS-` + ekor parent. */
export const ID_PREFIX: Record<(typeof GEOFENCE_TYPES)[number], string> = {
  loading: 'GF-LZ',
  dumping: 'GF-DZ',
  checkpoint: 'GF-CP',
  speed_zone: 'GF-SZ',
  restricted: 'GF-RZ',
  facility: 'GF-FC',
  destination: 'GF-DS',
}

export const geofenceIdSchema = z.string().regex(/^GF-[A-Z0-9-]+$/, 'ID geofence tidak valid')

// batas site (site-meta.json bounds) + sedikit kelonggaran
const lon = siteLon
const lat = siteLat
const position = z.tuple([lon, lat])

const ringSchema = z
  .array(position)
  .min(4)
  .max(201)
  .refine(
    (ring) => {
      const a = ring[0]
      const b = ring[ring.length - 1]
      return a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1]
    },
    { message: 'Polygon belum tertutup. Tutup bentuk dengan klik titik pertama' },
  )

/** Polygon satu ring, tertutup (titik pertama = terakhir). 4 sampai 200 titik. */
export const polygonSchema = z.object({ type: z.literal('Polygon'), coordinates: z.tuple([ringSchema]) })

/** Beberapa polygon satu ring (kotak antrian di tiap jalan masuk area). */
const multiPolygonSchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z
    .array(z.tuple([ringSchema]))
    .min(1)
    .max(8),
})

const shapeSchema = z.union([
  z.object({ kind: z.literal('polygon') }),
  z.object({ kind: z.literal('circle'), center: position, radiusM: z.number().min(10).max(2000) }),
])

const fields = {
  name: z.string().trim().min(3, 'Nama minimal 3 huruf').max(80),
  type: z.enum(GEOFENCE_TYPES),
  speedLimitKmh: z.number().int().min(5).max(80).nullable(),
  materialCode: z.string().max(20).nullable(),
  loaderUnitId: z.string().regex(UNIT_ID_RE, 'Excavator tidak valid').nullable(),
  /** front loading: waktu muat per truk (menit), dipakai kalibrasi fleet; null = bawaan */
  loadMin: z
    .number()
    .min(0.5, 'Waktu muat minimal 0,5 menit')
    .max(30, 'Waktu muat maksimal 30 menit')
    .nullable(),
  /** area dumping: jenis hauling ritase yang buang di sini (tab Internal / External di Ringkasan); null = belum */
  haulType: z.enum(HAUL_TYPES).nullable(),
  isActive: z.boolean(),
  /** request material: processor darurat yang dibuat di tempat, tanpa kotak antrian */
  urgent: z.boolean(),
  /** target request material (ritase atau volume satuan material); tercapai = worker menonaktifkan, null = tanpa target */
  urgentTarget: z
    .object({ unit: z.enum(URGENT_TARGET_UNITS), value: z.number().positive().max(1_000_000) })
    .nullable(),
  geometry: z.union([polygonSchema, multiPolygonSchema]),
  shape: shapeSchema,
}

const needsLimit = (o: { type?: string; speedLimitKmh?: number | null }) =>
  o.type !== 'speed_zone' || (o.speedLimitKmh ?? null) !== null

export const createGeofenceSchema = z
  .object({
    ...fields,
    speedLimitKmh: fields.speedLimitKmh.default(null),
    materialCode: fields.materialCode.default(null),
    loaderUnitId: fields.loaderUnitId.default(null),
    loadMin: fields.loadMin.default(null),
    haulType: fields.haulType.optional(),
    isActive: fields.isActive.default(true),
    urgent: fields.urgent.default(false),
    urgentTarget: fields.urgentTarget.default(null),
    shape: fields.shape.default({ kind: 'polygon' }),
    /** area kerja pemilik kotak antrian (wajib untuk tipe `destination`, kosong untuk tipe lain) */
    parentId: geofenceIdSchema.nullable().default(null),
  })
  .refine(needsLimit, { message: 'Zona speed wajib punya batas speed', path: ['speedLimitKmh'] })
  .refine((o) => (o.type === 'destination') === (o.parentId !== null), {
    message: 'Kotak antrian wajib punya area kerja',
    path: ['parentId'],
  })
  .refine((o) => !o.urgent || o.type === 'dumping', {
    message: 'Request material cuma untuk processor',
    path: ['urgent'],
  })
  .refine((o) => !o.urgent || o.materialCode !== null, {
    message: 'Request material wajib punya material',
    path: ['materialCode'],
  })
  .refine((o) => o.urgent || o.urgentTarget === null, {
    message: 'Target cuma untuk request material',
    path: ['urgentTarget'],
  })
export type CreateGeofenceInput = z.infer<typeof createGeofenceSchema>

export const updateGeofenceSchema = z
  .object({
    name: fields.name.optional(),
    // tipe destination cuma lewat "Gambar kotak antrian" (create dengan parentId)
    type: fields.type.exclude(['destination']).optional(),
    speedLimitKmh: fields.speedLimitKmh.optional(),
    materialCode: fields.materialCode.optional(),
    loaderUnitId: fields.loaderUnitId.optional(),
    loadMin: fields.loadMin.optional(),
    haulType: fields.haulType.optional(),
    isActive: fields.isActive.optional(),
    urgent: fields.urgent.optional(),
    urgentTarget: fields.urgentTarget.optional(),
    geometry: fields.geometry.optional(),
    shape: fields.shape.optional(),
    /** titik henti truk area muat/buang (simpul road di dalam area atau <= 20 m); null = pilih otomatis lagi */
    nodeId: z
      .string()
      .regex(/^[A-Z0-9_]{2,12}$/, 'Titik tidak valid')
      .nullable()
      .optional(),
    /** titik henti pindah dan fleet aktif bertruk ikut dihitung ulang: wajib true (kalau tidak 409) */
    confirmRouteChange: z.boolean().optional(),
    /** area kerja digeser: titik muat/buang di ujung road masuknya ikut digeser (bawaan true) */
    moveRoadEnd: z.boolean().optional(),
    /** `updatedAt` saat form dibuka: beda dengan di DB = 409 (perubahan admin lain tidak tertimpa diam-diam) */
    expectUpdatedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    (o) => Object.keys(o).some((k) => !['expectUpdatedAt', 'confirmRouteChange', 'moveRoadEnd'].includes(k)),
    {
      message: 'Tidak ada yang diubah',
    },
  )
export type UpdateGeofenceInput = z.infer<typeof updateGeofenceSchema>

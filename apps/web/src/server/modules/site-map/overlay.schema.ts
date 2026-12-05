import { z } from 'zod'

/** Batas file DXF desain (20 MB). */
export const MAX_OVERLAY_BYTES = 20 * 1024 * 1024

/** Zona UTM yang boleh dipilih: 50S..53S (default 52S) dan 50N..53N. */
export const OVERLAY_EPSG = [32650, 32651, 32652, 32653, 32750, 32751, 32752, 32753]
export const overlayEpsgSchema = z.coerce
  .number()
  .int()
  .refine((n) => OVERLAY_EPSG.includes(n), 'Sistem koordinat tidak didukung')
  .default(32752)

const coord = z.tuple([z.number(), z.number()])
const props = z.object({ elev: z.number().nullable() })

/** Batas kasar jumlah vertex/fitur (sama dengan batas parser DXF), penjaga murah sebelum service menghitung. */
const MAX_ITEMS = 100_000

/**
 * Hasil pratinjau yang dikirim balik untuk disimpan. Bentuknya dicek di sini; jumlah vertex dan rentang
 * koordinat dicek di service (kode error khusus). Properti di luar `elev` dibuang.
 */
export const overlayDataSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z
    .array(
      z.object({
        type: z.literal('Feature'),
        properties: props,
        geometry: z.discriminatedUnion('type', [
          z.object({ type: z.literal('LineString'), coordinates: z.array(coord).min(2).max(MAX_ITEMS) }),
          z.object({ type: z.literal('Point'), coordinates: coord }),
        ]),
      }),
    )
    .max(MAX_ITEMS),
})

export const createOverlaySchema = z.object({
  name: z.string().trim().min(1).max(80),
  epsg: overlayEpsgSchema,
  fileName: z.string().trim().min(1).max(255),
  data: overlayDataSchema,
})
export type CreateOverlayInput = z.infer<typeof createOverlaySchema>

export const updateOverlaySchema = z.object({ isVisible: z.boolean() })

export const overlayIdSchema = z.string().regex(/^OV-\d{4,}$/, 'ID overlay tidak valid')

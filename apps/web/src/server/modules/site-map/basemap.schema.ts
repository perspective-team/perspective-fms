import { z } from 'zod'

/** Batas file peta dasar (1 GB) dan ukuran potongan upload (8 MB, di bawah batas body proxy Next 10 MB). */
export const MAX_BASEMAP_BYTES = 1024 * 1024 * 1024
export const PART_SIZE = 8 * 1024 * 1024

/** Batas ukuran dicek di service (413 `FILE_TOO_BIG`), bukan di sini (400). */
export const createBasemapSchema = z.object({
  name: z.string().trim().min(1).max(80),
  fileName: z.string().trim().min(1).max(255),
  bytes: z.number().int().positive(),
  kind: z.enum(['pdf', 'tiff']).optional(),
})
export type CreateBasemapInput = z.infer<typeof createBasemapSchema>

export const basemapIdSchema = z.string().regex(/^BM-\d{4,}$/, 'ID peta dasar tidak valid')
export const partNoSchema = z.coerce.number().int().min(1).max(128)

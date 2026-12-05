import type { FeatureCollection, LineString, Point } from 'geojson'
import { z } from 'zod'

/** Status peta dasar; `uploading` = masih menerima potongan file (upload bertahap). */
export type BasemapStatus = 'uploading' | 'queued' | 'processing' | 'ready' | 'failed'

export type BasemapErrorCode =
  | 'NO_GEOREF'
  | 'AREA_TOO_LARGE'
  | 'OUT_OF_REGION'
  | 'UNREADABLE'
  | 'TIMEOUT'
  | 'INTERRUPTED'
  | 'MISSING_FILE'
  | 'DISK_FULL'
  | 'UPLOAD_ABANDONED'

/** Pesan di stream `mapconv:jobs`: web antri, worker konversi tile. */
export const mapconvJobSchema = z.object({ basemapId: z.string().regex(/^BM-\d{4,}$/) })
export type MapconvJob = z.infer<typeof mapconvJobSchema>

/**
 * Peta dasar aktif; `bounds` = [barat, selatan, timur, utara]. `version` = `processed_at` (epoch ms), dipasang di URL
 * tile (`?v=`) karena tile di-cache setahun dan id bisa dipakai lagi setelah `make reset`.
 */
export type ActiveBasemap = {
  id: string
  version: number
  bounds: [number, number, number, number]
  minZoom: number
  maxZoom: number
}

export type OverlayFeatureCollection = {
  id: string
  name: string
  data: FeatureCollection<LineString | Point, { elev: number | null }>
}

export type SiteMapData = { basemap: ActiveBasemap | null; overlays: OverlayFeatureCollection[] }

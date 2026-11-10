import { booleanPointInPolygon } from '@turf/turf'
import type { MultiPolygon, Polygon } from 'geojson'

export type PitArea = { name: string; geometry: Polygon | MultiPolygon }

/** Nama pit yang memuat titik (lon, lat), null kalau di luar semua pit (mis. ROM, disposal). */
export function pitAt(lon: number, lat: number, pits: readonly PitArea[]): string | null {
  return pits.find((p) => booleanPointInPolygon([lon, lat], p.geometry))?.name ?? null
}

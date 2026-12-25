import 'server-only'
import { profilePath, readRepoFile } from '@fms/shared/config'
import { siteFiles } from '@fms/shared/master'

/**
 * Layer peta (pit, disposal, label) profil aktif. Basemap tetap gambar bka di `/map`, tapi nama pit/dump
 * ikut profil. `LinearRing` (bukan GeoJSON standar) jadi `LineString` untuk MapLibre, sama dengan sync-assets.
 */
export function layout() {
  const fc = siteFiles.layout()
  return {
    ...fc,
    features: fc.features.map((f: { geometry?: { type?: string } }) =>
      f.geometry?.type === 'LinearRing' ? { ...f, geometry: { ...f.geometry, type: 'LineString' } } : f,
    ),
  }
}

/** File peta yang boleh disajikan `/api/map/site/<file>` beserta tipenya. */
const SITE_FILES: Record<string, string> = {
  'site-meta.json': 'application/json',
  'road-nodes.geojson': 'application/geo+json',
  'road-network.geojson': 'application/geo+json',
  'km-markers.geojson': 'application/geo+json',
  'cameras.geojson': 'application/geo+json',
  'contours.geojson': 'application/geo+json',
  'basemap-dark.webp': 'image/webp',
  'basemap-dark@2x.webp': 'image/webp',
  'basemap-light.webp': 'image/webp',
  'basemap-light@2x.webp': 'image/webp',
}

/** Isi file peta profil aktif (jatuh ke file bka kalau profil tidak punya), atau null kalau nama tidak dikenal. */
export function siteFile(name: string): { body: Buffer; type: string } | null {
  const type = SITE_FILES[name]
  if (!type) return null
  return { body: readRepoFile(profilePath('site', name)), type }
}

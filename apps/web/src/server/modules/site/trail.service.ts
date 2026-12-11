import 'server-only'
import type { FeatureCollection, LineString } from 'geojson'
import { TRAIL_GRID, type TrailRow, trailSegments } from './site.repository'
import type { TrailWindow } from './trail.schema'

export { TRAIL_GRID }

/** Sel gabungan per jendela: 3 hari = sel 2x2 (sekitar 22 m), 7 hari = 3x3 (sekitar 33 m), respon tetap kecil. */
export function trailCell(hours: TrailWindow): number {
  return hours >= 168 ? 3 : hours >= 72 ? 2 : 1
}

/** Jejak hauler `hours` jam ke belakang dari `now`, opsional satu fleet. */
export async function getTrail(hours: TrailWindow, fleetId: string | null, now: Date) {
  const from = new Date(now.getTime() - hours * 3_600_000)
  const geojson = trailGeoJSON(await trailSegments(from, now, fleetId, trailCell(hours)))
  const maxN = geojson.features.reduce((m, f) => Math.max(m, f.properties.n), 0)
  return { from: from.toISOString(), to: now.toISOString(), hours, fleetId, maxN, geojson }
}

export type TrailProps = { n: number; nu: number; units: string; unitN: string; fleets: string }

/**
 * Ruas sel grid jadi garis 2 titik dari `pts` (sel yang dekat road sudah digeser ke road). Properti datar (MapLibre tidak menyimpan array di fitur):
 * `units` (maks 6, terbanyak dulu), `unitN` (lintasan tiap unit, urutan sama) dan `fleets` dipisah koma.
 */
export function trailGeoJSON(rows: TrailRow[]): FeatureCollection<LineString, TrailProps> {
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => ({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [r.pts[0], r.pts[1]],
          [r.pts[2], r.pts[3]],
        ],
      },
      properties: {
        n: r.n,
        nu: r.nu,
        units: r.units.join(','),
        unitN: r.unitN.join(','),
        fleets: r.fleets.join(','),
      },
    })),
  }
}

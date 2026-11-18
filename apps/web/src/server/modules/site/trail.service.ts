import 'server-only'
import type { FeatureCollection, LineString } from 'geojson'
import { TRAIL_GRID, type TrailRow, trailSegments } from './site.repository'

export { TRAIL_GRID }

/** Jejak hauler `hours` jam ke belakang dari `now`, opsional satu fleet. */
export async function getTrail(hours: 1 | 8 | 24, fleetId: string | null, now: Date) {
  const from = new Date(now.getTime() - hours * 3_600_000)
  const geojson = trailGeoJSON(await trailSegments(from, now, fleetId))
  const maxN = geojson.features.reduce((m, f) => Math.max(m, f.properties.n), 0)
  return { from: from.toISOString(), to: now.toISOString(), hours, fleetId, maxN, geojson }
}

/** Ruas sel grid (bilangan bulat) jadi garis 2 titik dengan jumlah lintasan `n`. */
export function trailGeoJSON(rows: TrailRow[]): FeatureCollection<LineString, { n: number }> {
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => ({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [r.x1 / TRAIL_GRID, r.y1 / TRAIL_GRID],
          [r.x2 / TRAIL_GRID, r.y2 / TRAIL_GRID],
        ],
      },
      properties: { n: r.n },
    })),
  }
}

/**
 * Titik label nama area (geofence dari Site Editor) untuk peta live. Dihitung sekali tiap data geofence berubah,
 * bukan per frame. Titik selalu di dalam poligon: pusat massa kalau jatuh di dalam, kalau tidak (bentuk L/U) titik di permukaan.
 */
import { area, booleanPointInPolygon, centerOfMass, pointOnFeature, polygon } from '@turf/turf'
import type { Feature, FeatureCollection, Point, Position } from 'geojson'

/** Garis mendatar lewat pusat: tengah potongan terlebar yang ada di dalam poligon (pointOnFeature bisa jatuh di sudut). */
function scanlinePoint(rings: Position[][], y: number): Position | null {
  const xs: number[] = []
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const [x1 = 0, y1 = 0] = ring[i - 1] ?? []
      const [x2 = 0, y2 = 0] = ring[i] ?? []
      if (y1 > y !== y2 > y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
    }
  xs.sort((a, b) => a - b)
  let best: Position | null = null
  let width = 0
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const a = xs[i] ?? 0
    const b = xs[i + 1] ?? 0
    if (b - a > width) {
      width = b - a
      best = [(a + b) / 2, y]
    }
  }
  return best
}

export function labelPoint(rings: Position[][]): Position {
  const poly = polygon(rings)
  const c = centerOfMass(poly).geometry.coordinates
  if (booleanPointInPolygon(c, poly, { ignoreBoundary: true })) return c
  return scanlinePoint(rings, c[1] ?? 0) ?? pointOnFeature(poly).geometry.coordinates
}

export function areaLabelPoints(fc: FeatureCollection | null): FeatureCollection<Point> {
  const features: Feature<Point>[] = []
  for (const f of fc?.features ?? []) {
    const p = f.properties ?? {}
    const name = typeof p.name === 'string' ? p.name.trim() : ''
    if (!name || p.isActive === false) continue
    const g = f.geometry
    // multipolygon: label di bagian terluas saja, supaya satu area satu nama
    const parts = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []
    const biggest = parts
      .filter((r) => (r[0]?.length ?? 0) >= 4)
      .reduce<Position[][] | null>(
        (best, r) => (!best || area(polygon(r)) > area(polygon(best)) ? r : best),
        null,
      )
    if (!biggest) continue
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: labelPoint(biggest) },
      properties: { id: p.id, name, type: p.type },
    })
  }
  return { type: 'FeatureCollection', features }
}

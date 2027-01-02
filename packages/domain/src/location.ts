/**
 * Label lokasi manusiawi + linear referencing KM HR-01. Lihat docs/03-domain-mining.md bagian 8.
 * Satu fungsi `describeLocation` dipakai worker, web, dan tablet.
 */
import {
  booleanPointInPolygon,
  lineString,
  nearestPointOnLine,
  point,
  distance as turfDistance,
  length as turfLength,
} from '@turf/turf'
import type { Feature, LineString, MultiPolygon, Point, Polygon, Position } from 'geojson'
import { fmtDistance, fmtKm } from './format'
import { chainRoad } from './sta'

export type RoadSegmentProps = {
  id: string
  road: string
  road_name: string
  from_node: string
  to_node: string
  kind: string
  length_m: number
  speed_limit_kmh: number
}

export type RoadNodeProps = { id: string; kind: string; name: string }

export type GeofenceProps = {
  id: string
  type: string
  name: string
  speed_limit_kmh?: number | null
  active?: boolean
}

export type SiteGeo = {
  segments: Feature<LineString, RoadSegmentProps>[]
  nodes: Feature<Point, RoadNodeProps>[]
  geofences: Feature<Polygon | MultiPolygon, GeofenceProps>[]
}

export type LocationInfo = {
  label: string
  /** KM di HR-01 kalau unit ada di HR-01 */
  km: number | null
  roadCode: string | null
  segmentId: string | null
  geofenceId: string | null
  /** jarak ke as jalan terdekat (m) */
  distanceToRoadM: number | null
}

/** Jalan utama dengan patok KM, KM 0 di ROM. */
export const MAIN_ROAD = 'HR-01'
/** Tipe geofence yang dipakai sebagai nama tempat. */
const NAMED_AREA_TYPES = new Set(['loading', 'dumping', 'facility'])
/** Toleransi jarak dari as jalan supaya masih dianggap "di jalan". */
const ON_ROAD_EXTRA_M = 25
/** Radius penanda "(dekat X)". */
const NEAR_NODE_M = 450

export type Locator = {
  describe(lon: number, lat: number): LocationInfo
  /** Titik di HR-01 untuk KM tertentu. */
  pointAtKm(km: number): Position
  /** Panjang HR-01 (m). */
  mainRoadLengthM: number
  /** Segmen jalan terdekat + jarak (m). */
  nearestSegment(
    lon: number,
    lat: number,
  ): { segment: Feature<LineString, RoadSegmentProps>; distanceM: number }
}

function buildMainRoad(segments: Feature<LineString, RoadSegmentProps>[]): Feature<LineString> | null {
  const parts = segments.filter((s) => s.properties.road === MAIN_ROAD)
  // site tanpa jalan hauling utama (tes GPS dalam kota): lokasi tanpa KM
  if (parts.length === 0) return null
  const byId = new Map(parts.map((s) => [s.properties.id, s]))
  // urut dari titik nol lewat simpul (bukan urut ID: potongan ruas dari Site Editor bernama E-001)
  const [chain] = chainRoad(
    parts.map((s) => ({
      id: s.properties.id,
      road: s.properties.road,
      from_node: s.properties.from_node,
      to_node: s.properties.to_node,
      coordinates: s.geometry.coordinates as [number, number][],
    })),
  )
  const coords: Position[] = []
  for (const it of chain?.items ?? []) {
    const raw = byId.get(it.id)?.geometry.coordinates ?? []
    const c = it.reversed ? [...raw].reverse() : raw
    coords.push(...(coords.length === 0 ? c : c.slice(1)))
  }
  return lineString(coords)
}

export function createLocator(geo: SiteGeo): Locator {
  const main = buildMainRoad(geo.segments)
  const mainLenKm = main ? turfLength(main, { units: 'kilometers' }) : 0
  const nodeById = new Map(geo.nodes.map((n) => [n.properties.id, n]))
  const roadWidth = (s: Feature<LineString, RoadSegmentProps>) =>
    ((s.properties as RoadSegmentProps & { width_m?: number }).width_m ?? 20) / 2 + ON_ROAD_EXTRA_M

  /** null = site belum punya jalan */
  function findSegment(lon: number, lat: number) {
    const pt = point([lon, lat])
    let best: { segment: Feature<LineString, RoadSegmentProps>; distanceM: number } | null = null
    for (const s of geo.segments) {
      const np = nearestPointOnLine(s, pt, { units: 'meters' })
      const d = np.properties.dist ?? Number.POSITIVE_INFINITY
      if (!best || d < best.distanceM) best = { segment: s, distanceM: d }
    }
    return best
  }

  function nearestSegment(lon: number, lat: number) {
    const best = findSegment(lon, lat)
    if (!best) throw new Error('Data jalan kosong')
    return best
  }

  function nearestNode(lon: number, lat: number, filter?: (n: Feature<Point, RoadNodeProps>) => boolean) {
    const pt = point([lon, lat])
    let best: { node: Feature<Point, RoadNodeProps>; distanceM: number } | null = null
    for (const n of geo.nodes) {
      if (filter && !filter(n)) continue
      const d = turfDistance(pt, n, { units: 'meters' })
      if (!best || d < best.distanceM) best = { node: n, distanceM: d }
    }
    return best
  }

  function describe(lon: number, lat: number): LocationInfo {
    const pt = point([lon, lat])

    // 1. Di dalam area bernama (muat, buang, fasilitas)
    for (const g of geo.geofences) {
      if (g.properties.active === false || !NAMED_AREA_TYPES.has(g.properties.type)) continue
      if (booleanPointInPolygon(pt, g)) {
        const seg = findSegment(lon, lat)
        return {
          label: g.properties.name,
          km: null,
          roadCode: seg?.segment.properties.road ?? null,
          segmentId: seg?.segment.properties.id ?? null,
          geofenceId: g.properties.id,
          distanceToRoadM: seg?.distanceM ?? null,
        }
      }
    }

    const seg = findSegment(lon, lat)
    const onRoad = seg !== null && seg.distanceM <= roadWidth(seg.segment)
    const near = nearestNode(lon, lat)
    const nearLabel = near && near.distanceM <= NEAR_NODE_M ? ` (dekat ${near.node.properties.name})` : ''

    // 2. Di HR-01: linear referencing ke KM
    if (onRoad && main && seg.segment.properties.road === MAIN_ROAD) {
      const np = nearestPointOnLine(main, pt, { units: 'kilometers' })
      const km = Math.min(mainLenKm, Math.max(0, np.properties.location ?? 0))
      return {
        label: `${MAIN_ROAD} ${fmtKm(km)}${nearLabel}`,
        km: Math.round(km * 10) / 10,
        roadCode: MAIN_ROAD,
        segmentId: seg.segment.properties.id,
        geofenceId: null,
        distanceToRoadM: seg.distanceM,
      }
    }

    // 3. Di jalan lain: "HR-02, 600 m dari Simpang Tengah"
    if (onRoad) {
      const { from_node, to_node, road } = seg.segment.properties
      const ends = [nodeById.get(from_node), nodeById.get(to_node)].filter(
        (n): n is Feature<Point, RoadNodeProps> => !!n,
      )
      let ref: { node: Feature<Point, RoadNodeProps>; distanceM: number } | null = null
      for (const n of ends) {
        const d = turfDistance(pt, n, { units: 'meters' })
        if (!ref || d < ref.distanceM) ref = { node: n, distanceM: d }
      }
      const label = ref
        ? ref.distanceM < 60
          ? `${road}, ${ref.node.properties.name}`
          : `${road}, ${fmtDistance(ref.distanceM)} dari ${ref.node.properties.name}`
        : road
      return {
        label,
        km: null,
        roadCode: road,
        segmentId: seg.segment.properties.id,
        geofenceId: null,
        distanceToRoadM: seg.distanceM,
      }
    }

    // 4. Fallback: node terdekat + jarak
    const label = near
      ? `${fmtDistance(near.distanceM)} dari ${near.node.properties.name}`
      : 'Lokasi tidak dikenal'
    return {
      label,
      km: null,
      roadCode: null,
      segmentId: null,
      geofenceId: null,
      distanceToRoadM: seg?.distanceM ?? null,
    }
  }

  function pointAtKm(km: number): Position {
    if (!main) throw new Error(`Jalan ${MAIN_ROAD} tidak ada di data jalan`)
    const target = Math.min(mainLenKm, Math.max(0, km))
    const coords = main.geometry.coordinates
    let acc = 0
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1] as Position
      const b = coords[i] as Position
      const d = turfDistance(a, b, { units: 'kilometers' })
      if (acc + d >= target) {
        const t = d > 0 ? (target - acc) / d : 0
        return [(a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t, (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t]
      }
      acc += d
    }
    return coords[coords.length - 1] as Position
  }

  return { describe, pointAtKm, mainRoadLengthM: mainLenKm * 1000, nearestSegment }
}

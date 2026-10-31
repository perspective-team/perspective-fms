/** Data geometri site dari DB dalam bentuk GeoJSON (untuk locator, interpreter, dan peta). */
import type { Db } from '../client'

export type RoadSegmentRow = {
  id: string
  roadCode: string
  roadName: string
  fromNode: string
  toNode: string
  kind: string
  lengthM: number
  speedLimitKmh: number
  widthM: number | null
  gradePct: number | null
  twoWay: boolean
  geometry: { type: 'LineString'; coordinates: number[][] }
}

export type RoadNodeRow = {
  id: string
  kind: string
  name: string
  elevRl: number | null
  geometry: { type: 'Point'; coordinates: [number, number] }
}

export type GeofenceRow = {
  id: string
  name: string
  type: 'loading' | 'dumping' | 'checkpoint' | 'speed_zone' | 'restricted' | 'facility'
  speedLimitKmh: number | null
  materialCode: string | null
  loaderUnitId: string | null
  nodeId: string | null
  isActive: boolean
  props: Record<string, unknown>
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] }
}

export async function loadRoadSegments(sql: Db): Promise<RoadSegmentRow[]> {
  return sql<RoadSegmentRow[]>`
    SELECT id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh, width_m, grade_pct, two_way,
           ST_AsGeoJSON(geom)::jsonb AS geometry
    FROM road_segment ORDER BY id`
}

export async function loadRoadNodes(sql: Db): Promise<RoadNodeRow[]> {
  return sql<RoadNodeRow[]>`
    SELECT id, kind, name, elev_rl, ST_AsGeoJSON(geom)::jsonb AS geometry FROM road_node ORDER BY id`
}

export async function loadGeofences(sql: Db): Promise<GeofenceRow[]> {
  return sql<GeofenceRow[]>`
    SELECT id, name, type, speed_limit_kmh, material_code, loader_unit_id, node_id, is_active, props,
           ST_AsGeoJSON(geom, 7)::jsonb AS geometry
    FROM geofence ORDER BY id`
}

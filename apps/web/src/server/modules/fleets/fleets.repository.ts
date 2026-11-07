import 'server-only'
import type { FleetCalibration } from '@fms/shared'
import { db, type Tx } from '../../db'

export type FleetRow = {
  id: string
  name: string
  isActive: boolean
  loaderUnitId: string
  loaderModel: string
  materialCode: string
  materialName: string
  materialUnit: string
  loadGeofenceId: string | null
  loadName: string | null
  dumpGeofenceId: string | null
  dumpName: string | null
  haulRouteId: string | null
  returnRouteId: string | null
  haulKm: number | null
  calibration: FleetCalibration
  truckIds: string[]
  used: boolean
  updatedAt: Date
  updatedByName: string | null
}

/** Fleet lengkap untuk kartu Setting fleet + konteks validasi. */
export async function fleetRows(): Promise<FleetRow[]> {
  return db()<FleetRow[]>`
    SELECT f.id, f.name, f.is_active, f.loader_unit_id, u.model_id AS loader_model, f.material_code,
           m.name AS material_name, m.unit AS material_unit, f.load_geofence_id, lg.name AS load_name,
           f.dump_geofence_id, dg.name AS dump_name, f.haul_route_id, f.return_route_id,
           round((r.length_m / 1000)::numeric, 2)::float8 AS haul_km, f.calibration,
           coalesce((SELECT array_agg(fa.unit_id ORDER BY fa.unit_id) FROM fleet_assignment fa
                     WHERE fa.fleet_id = f.id AND fa.ended_at IS NULL), '{}') AS truck_ids,
           (EXISTS (SELECT 1 FROM cycle c WHERE c.fleet_id = f.id)
             OR EXISTS (SELECT 1 FROM fleet_assignment fa WHERE fa.fleet_id = f.id)
             OR EXISTS (SELECT 1 FROM dispatch_order o WHERE o.fleet_id = f.id
                          OR o.route_id IN (f.haul_route_id, f.return_route_id))
             OR EXISTS (SELECT 1 FROM dispatch_suggestion s WHERE s.from_fleet_id = f.id OR s.to_fleet_id = f.id)
             OR EXISTS (SELECT 1 FROM message ms WHERE ms.conversation_id = 'broadcast:' || f.id)) AS used,
           f.updated_at, au.full_name AS updated_by_name
    FROM fleet f
    JOIN unit u ON u.id = f.loader_unit_id
    JOIN material m ON m.code = f.material_code
    LEFT JOIN geofence lg ON lg.id = f.load_geofence_id
    LEFT JOIN geofence dg ON dg.id = f.dump_geofence_id
    LEFT JOIN route r ON r.id = f.haul_route_id
    LEFT JOIN app_user au ON au.id = f.updated_by
    ORDER BY f.is_active DESC, length(f.id), f.id`
}

export type ModelSpecs = {
  passes?: Record<string, number>
  cycle_s?: number
  dump_s?: number
  speed?: Record<string, number>
  fuel?: { working_lph?: number }
}

export type LoaderRow = {
  unitId: string
  modelId: string
  specs: ModelSpecs
  areaId: string | null
  areaName: string | null
  areaNodeId: string | null
  areaActive: boolean | null
  areaMaterial: string | null
}

/** Excavator aktif + area muat (geofence loading yang `loader_unit_id`-nya excavator ini, aktif dulu). */
export async function loaderRows(): Promise<LoaderRow[]> {
  return db()<LoaderRow[]>`
    SELECT u.id AS unit_id, u.model_id, m.specs,
           g.id AS area_id, g.name AS area_name, g.node_id AS area_node_id, g.is_active AS area_active,
           g.material_code AS area_material
    FROM unit u
    JOIN equipment_model m ON m.id = u.model_id
    LEFT JOIN LATERAL (
      SELECT id, name, node_id, is_active, material_code FROM geofence
      WHERE type = 'loading' AND loader_unit_id = u.id
      ORDER BY is_active DESC, id LIMIT 1
    ) g ON true
    WHERE u.class = 'excavator' AND u.is_active
    ORDER BY u.id`
}

export type DumpRow = {
  id: string
  name: string
  nodeId: string | null
  materialCode: string | null
  isActive: boolean
}

export async function dumpRows(): Promise<DumpRow[]> {
  return db()<DumpRow[]>`
    SELECT id, name, node_id, material_code, is_active FROM geofence WHERE type = 'dumping' ORDER BY id`
}

export type TruckRow = { unitId: string; modelId: string; fleetId: string | null; specs: ModelSpecs }

export async function truckRows(): Promise<TruckRow[]> {
  return db()<TruckRow[]>`
    SELECT u.id AS unit_id, u.model_id, fa.fleet_id, m.specs
    FROM unit u
    JOIN equipment_model m ON m.id = u.model_id
    LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    WHERE u.class = 'dump_truck' AND u.is_active
    ORDER BY u.id`
}

export async function modelSpecs(): Promise<Map<string, ModelSpecs>> {
  const rows = await db()<{ id: string; specs: ModelSpecs }[]>`SELECT id, specs FROM equipment_model`
  return new Map(rows.map((r) => [r.id, r.specs]))
}

export type StoredRoute = {
  id: string
  fromNode: string
  toNode: string
  nodeIds: string[]
  edges: { edge: string; dir: 'forward' | 'reverse' }[]
  lengthM: number
  geometry: { type: 'LineString'; coordinates: [number, number][] } | null
}

export async function storedRoutes(ids: string[]): Promise<StoredRoute[]> {
  return db()<StoredRoute[]>`
    SELECT id, from_node, to_node, node_ids, edges, coalesce(length_m, 0)::float8 AS length_m,
           ST_AsGeoJSON(geom, 7)::jsonb AS geometry
    FROM route WHERE id = ANY(${ids})`
}

/** Material area muat diganti (ikut material fleet). */
export async function setLoadAreaMaterial(tx: Tx, geofenceId: string, materialCode: string, at: Date) {
  await tx`UPDATE geofence SET material_code = ${materialCode}, updated_at = ${at} WHERE id = ${geofenceId}`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'fleet', ${id}, ${tx.json(data as never)})`
}

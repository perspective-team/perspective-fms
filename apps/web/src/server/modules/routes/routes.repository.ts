import 'server-only'
import { loadRoadNodes, loadRoadSegments } from '@fms/db'
import type { EdgeRef } from '@fms/domain'
import { db, type Tx } from '../../db'

export type RouteRow = {
  id: string
  name: string
  kind: 'haul' | 'return' | 'facility' | 'custom'
  fleetId: string | null
  fromNode: string | null
  toNode: string | null
  nodeIds: string[]
  edges: EdgeRef[]
  waypoints: { nodeId: string }[]
  lengthM: number | null
  geometry: { type: 'LineString'; coordinates: [number, number][] } | null
  createdAt: Date
  /** dipakai fleet atau perintah, tidak bisa dihapus */
  used: boolean
}

export async function list(): Promise<RouteRow[]> {
  return db()<RouteRow[]>`
    SELECT r.id, r.name, r.kind, r.fleet_id, r.from_node, r.to_node, r.node_ids, r.edges, r.waypoints, r.length_m,
           ST_AsGeoJSON(r.geom, 7)::jsonb AS geometry, r.created_at,
           (EXISTS (SELECT 1 FROM fleet f WHERE f.haul_route_id = r.id OR f.return_route_id = r.id)
            OR EXISTS (SELECT 1 FROM dispatch_order o WHERE o.route_id = r.id)) AS used
    FROM route r ORDER BY (r.kind = 'custom') DESC, r.created_at DESC, r.id`
}

export async function findOne(id: string) {
  const rows = await db()<RouteRow[]>`
    SELECT id, name, kind, fleet_id, from_node, to_node, node_ids, edges, waypoints, length_m, NULL AS geometry,
           created_at, false AS used
    FROM route WHERE id = ${id}`
  return rows[0] ?? null
}

export async function roadData() {
  const sql = db()
  return Promise.all([loadRoadSegments(sql), loadRoadNodes(sql)])
}

export async function nextId(tx: Tx): Promise<string> {
  const [r] = await tx<{ n: number }[]>`
    SELECT coalesce(max(substring(id FROM '^R-C-(\\d+)$')::int), 0) + 1 AS n FROM route WHERE id ~ '^R-C-\\d+$'`
  return `R-C-${String(r?.n ?? 1).padStart(2, '0')}`
}

export async function insert(
  tx: Tx,
  r: {
    id: string
    name: string
    fromNode: string
    toNode: string
    nodeIds: string[]
    edges: EdgeRef[]
    waypoints: { nodeId: string }[]
    lengthM: number
    coordinates: [number, number][]
    actor: string
  },
) {
  const line = JSON.stringify({ type: 'LineString', coordinates: r.coordinates })
  await tx`
    INSERT INTO route (id, name, kind, from_node, to_node, node_ids, edges, waypoints, length_m, geom, created_by)
    VALUES (${r.id}, ${r.name}, 'custom', ${r.fromNode}, ${r.toNode}, ${r.nodeIds}, ${tx.json(r.edges as never)},
            ${tx.json(r.waypoints as never)}, ${r.lengthM}, ST_SetSRID(ST_GeomFromGeoJSON(${line}), 4326), ${r.actor})`
}

export async function isUsed(tx: Tx, id: string): Promise<boolean> {
  const [r] = await tx<{ used: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM fleet WHERE haul_route_id = ${id} OR return_route_id = ${id})
        OR EXISTS (SELECT 1 FROM dispatch_order WHERE route_id = ${id}) AS used`
  return r?.used === true
}

export async function remove(tx: Tx, id: string) {
  await tx`DELETE FROM route WHERE id = ${id}`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'route', ${id}, ${tx.json(data as never)})`
}

/** Truk aktif di fleet (tujuan "kirim ke fleet"). */
export async function fleetTrucks(fleetId: string): Promise<string[]> {
  const rows = await db()<{ unitId: string }[]>`
    SELECT unit_id FROM fleet_assignment WHERE fleet_id = ${fleetId} AND ended_at IS NULL ORDER BY unit_id`
  return rows.map((r) => r.unitId)
}

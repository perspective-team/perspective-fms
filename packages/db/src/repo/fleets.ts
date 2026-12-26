/**
 * SQL fleet bersama: Setting fleet di web (simpan), simulator (baca saja) dan Demo reset.
 * Rute fleet disimpan sebagai `route` kind haul/return dengan id `R-{fleetId}-HAUL/RETURN`.
 */
import {
  type FleetCalibration,
  type FleetRouteDef,
  type FleetWorldData,
  HAULER_CLASSES,
  type HaulGroup,
  type SimFleetDef,
} from '@fms/shared'
import type { FleetMaster, RouteMaster } from '@fms/shared/master'
import type { Db, DbTx } from '../client'
import { loadModelPayloads } from './materials'
import { loadRoadNodes, loadRoadSegments, loadSpeedSigns } from './site-geo'

type Sql = Db | DbTx

export const haulRouteId = (fleetId: string) => `R-${fleetId}-HAUL`
export const returnRouteId = (fleetId: string) => `R-${fleetId}-RETURN`
export const broadcastId = (fleetId: string) => `broadcast:${fleetId}`

type RouteCols = {
  id: string
  fromNode: string
  toNode: string
  edges: FleetRouteDef['edges']
  lengthM: number
}

/** Fleet yang punya rute haul + return, untuk simulator. */
export async function loadFleetWorld(sql: Sql): Promise<FleetWorldData> {
  const rows = await sql<
    {
      id: string
      name: string
      loaderUnitId: string | null
      materialCode: string
      isActive: boolean
      loadGeofenceId: string | null
      dumpGeofenceId: string | null
      loadGfNode: string | null
      dumpGfNode: string | null
      calibration: FleetCalibration
      haul: RouteCols
      ret: RouteCols
    }[]
  >`
    SELECT f.id, f.name, f.loader_unit_id, f.material_code, f.is_active, f.load_geofence_id, f.dump_geofence_id,
           lg.node_id AS load_gf_node, dg.node_id AS dump_gf_node, f.calibration,
           jsonb_build_object('id', h.id, 'fromNode', h.from_node, 'toNode', h.to_node, 'edges', h.edges,
                              'lengthM', coalesce(h.length_m, 0)::float8) AS haul,
           jsonb_build_object('id', r.id, 'fromNode', r.from_node, 'toNode', r.to_node, 'edges', r.edges,
                              'lengthM', coalesce(r.length_m, 0)::float8) AS ret
    FROM fleet f
    JOIN route h ON h.id = f.haul_route_id
    JOIN route r ON r.id = f.return_route_id
    LEFT JOIN geofence lg ON lg.id = f.load_geofence_id
    LEFT JOIN geofence dg ON dg.id = f.dump_geofence_id
    ORDER BY length(f.id), f.id`
  const fleets: SimFleetDef[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    loaderId: r.loaderUnitId,
    material: r.materialCode,
    active: r.isActive,
    loadGeofenceId: r.loadGeofenceId,
    dumpGeofenceId: r.dumpGeofenceId,
    loadNode: r.loadGfNode ?? r.haul.fromNode,
    dumpNode: r.dumpGfNode ?? r.haul.toNode,
    haul: r.haul,
    ret: r.ret,
    calibration: r.calibration,
  }))

  const asg = await sql<{ unitId: string; fleetId: string | null; dumpNode: string | null }[]>`
    SELECT u.id AS unit_id, fa.fleet_id, og.node_id AS dump_node
    FROM unit u
    LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    LEFT JOIN geofence og ON og.id = fa.dump_geofence_id
    WHERE u.class = ANY(${HAULER_CLASSES}::text[])
    ORDER BY u.id`
  const assignments: Record<string, string | null> = {}
  const dumpOverrides: Record<string, string> = {}
  for (const a of asg) {
    assignments[a.unitId] = a.fleetId
    if (a.dumpNode) dumpOverrides[a.unitId] = a.dumpNode
  }

  const payloads: Record<string, Record<string, number>> = {}
  for (const p of await loadModelPayloads(sql)) {
    const m = payloads[p.modelId] ?? {}
    m[p.materialCode] = p.payload
    payloads[p.modelId] = m
  }
  const [segs, nodes, signs] = await Promise.all([
    loadRoadSegments(sql),
    loadRoadNodes(sql),
    loadSpeedSigns(sql),
  ])
  const roads = {
    edges: segs.map((s) => ({
      id: s.id,
      road: s.roadCode,
      road_name: s.roadName,
      from_node: s.fromNode,
      to_node: s.toNode,
      kind: s.kind,
      length_m: s.lengthM,
      speed_limit_kmh: s.speedLimitKmh,
      grade_pct: s.gradePct,
      two_way: s.twoWay,
      active: s.isActive,
      coordinates: s.geometry.coordinates as [number, number][],
    })),
    nodes: nodes.map((n) => ({ id: n.id, kind: n.kind, name: n.name, coordinates: n.geometry.coordinates })),
    signs,
  }
  return { fleets, assignments, payloads, dumpOverrides, roads }
}

export type FleetRecord = {
  id: string
  name: string
  loaderUnitId: string | null
  materialCode: string
  loadGeofenceId: string | null
  dumpGeofenceId: string | null
  haulRouteId: string | null
  returnRouteId: string | null
  isActive: boolean
  calibration: FleetCalibration
  createdAt: Date
  createdBy: string | null
  updatedAt: Date
  updatedBy: string | null
}

export async function getFleet(sql: Sql, id: string): Promise<FleetRecord | null> {
  const [row] = await sql<FleetRecord[]>`
    SELECT id, name, loader_unit_id, material_code, load_geofence_id, dump_geofence_id, haul_route_id,
           return_route_id, is_active, calibration, created_at, created_by, updated_at, updated_by
    FROM fleet WHERE id = ${id}`
  return row ?? null
}

/** Kode fleet berikutnya `F{max+1}`. Wajib di dalam transaksi (advisory lock sampai commit). */
export async function nextFleetId(sql: Sql): Promise<string> {
  await sql`SELECT pg_advisory_xact_lock(hashtext('fleet_id'))`
  const [row] = await sql<{ n: number }[]>`
    SELECT coalesce(max(substring(id FROM 2)::int), 0)::int + 1 AS n FROM fleet WHERE id ~ '^F[0-9]+$'`
  return `F${row?.n ?? 1}`
}

export type FleetRouteWrite = {
  id: string
  name: string
  kind: 'haul' | 'return'
  fleetId: string
  fromNode: string
  toNode: string
  nodeIds: string[]
  edges: FleetRouteDef['edges']
  lengthM: number
  coordinates: [number, number][]
}

export async function upsertFleetRoute(sql: Sql, r: FleetRouteWrite, actor: string | null): Promise<void> {
  const geom =
    r.coordinates.length >= 2
      ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify({ type: 'LineString', coordinates: r.coordinates })}), 4326)`
      : sql`NULL`
  await sql`
    INSERT INTO route (id, name, kind, fleet_id, from_node, to_node, node_ids, edges, length_m, geom, created_by)
    VALUES (${r.id}, ${r.name}, ${r.kind}, ${r.fleetId}, ${r.fromNode}, ${r.toNode}, ${r.nodeIds},
            ${sql.json(r.edges as never)}, ${r.lengthM}, ${geom}, ${actor})
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name, kind = EXCLUDED.kind, fleet_id = EXCLUDED.fleet_id, from_node = EXCLUDED.from_node,
      to_node = EXCLUDED.to_node, node_ids = EXCLUDED.node_ids, edges = EXCLUDED.edges,
      length_m = EXCLUDED.length_m, geom = EXCLUDED.geom`
}

export type FleetWrite = {
  id: string
  name: string
  materialCode: string
  /** front loading, kunci fleet */
  loadGeofenceId: string
  dumpGeofenceId: string | null
  isActive: boolean
  haulGroup?: HaulGroup | null
  calibration: FleetCalibration
  actor: string | null
  at: Date
}

/** Fleet baru + percakapan broadcast. Rute `R-{id}-HAUL/RETURN` harus sudah ada (FK langsung). */
export async function insertFleet(sql: Sql, f: FleetWrite): Promise<void> {
  await sql`
    INSERT INTO fleet (id, name, material_code, load_geofence_id, dump_geofence_id, haul_route_id,
                       return_route_id, is_active, haul_group, calibration, created_at, created_by, updated_at, updated_by)
    VALUES (${f.id}, ${f.name}, ${f.materialCode}, ${f.loadGeofenceId}, ${f.dumpGeofenceId},
            ${haulRouteId(f.id)}, ${returnRouteId(f.id)}, ${f.isActive}, ${f.haulGroup ?? null}, ${sql.json(f.calibration as never)},
            ${f.at}, ${f.actor}, ${f.at}, ${f.actor})`
  await sql`
    INSERT INTO conversation (id, kind, fleet_id, title) VALUES (${broadcastId(f.id)}, 'broadcast', ${f.id}, ${f.name})
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, fleet_id = EXCLUDED.fleet_id`
}

export type FleetPatch = Partial<Omit<FleetWrite, 'id' | 'actor' | 'at'>> & {
  /** cuma alur lama Cari pengganti excavator (dorman sejak fleet dikunci front) */
  loaderUnitId?: string | null
  actor: string
  at: Date
}

export async function updateFleet(sql: Sql, id: string, patch: FleetPatch): Promise<void> {
  const row: Record<string, unknown> = { updatedAt: patch.at, updatedBy: patch.actor }
  if (patch.name !== undefined) row.name = patch.name
  if (patch.loaderUnitId !== undefined) row.loaderUnitId = patch.loaderUnitId
  if (patch.materialCode !== undefined) row.materialCode = patch.materialCode
  if (patch.loadGeofenceId !== undefined) row.loadGeofenceId = patch.loadGeofenceId
  if (patch.dumpGeofenceId !== undefined) row.dumpGeofenceId = patch.dumpGeofenceId
  if (patch.isActive !== undefined) row.isActive = patch.isActive
  if (patch.haulGroup !== undefined) row.haulGroup = patch.haulGroup
  if (patch.calibration !== undefined) row.calibration = sql.json(patch.calibration as never)
  await sql`UPDATE fleet SET ${sql(row)} WHERE id = ${id}`
  if (patch.name !== undefined)
    await sql`UPDATE conversation SET title = ${patch.name} WHERE id = ${broadcastId(id)}`
}

export type FleetUsage = {
  openTrucks: number
  cycles: number
  assignments: number
  orders: number
  suggestions: number
  messages: number
}

export async function fleetUsage(sql: Sql, id: string): Promise<FleetUsage> {
  const [row] = await sql<FleetUsage[]>`
    SELECT
      (SELECT count(*)::int FROM fleet_assignment WHERE fleet_id = ${id} AND ended_at IS NULL) AS open_trucks,
      (SELECT count(*)::int FROM cycle WHERE fleet_id = ${id}) AS cycles,
      (SELECT count(*)::int FROM fleet_assignment WHERE fleet_id = ${id}) AS assignments,
      (SELECT count(*)::int FROM dispatch_order
        WHERE fleet_id = ${id} OR route_id IN (${haulRouteId(id)}, ${returnRouteId(id)})) AS orders,
      (SELECT count(*)::int FROM dispatch_suggestion
        WHERE from_fleet_id = ${id} OR to_fleet_id = ${id}) AS suggestions,
      (SELECT count(*)::int FROM message WHERE conversation_id = ${broadcastId(id)}) AS messages`
  return row as FleetUsage
}

/** Hapus fleet, rutenya, dan percakapan broadcast-nya. Pemanggil memastikan `fleetUsage` kosong. */
export async function deleteFleet(sql: Sql, id: string): Promise<void> {
  await sql`DELETE FROM conversation WHERE id = ${broadcastId(id)}`
  await sql`DELETE FROM fleet WHERE id = ${id}`
  await sql`DELETE FROM route WHERE fleet_id = ${id} OR id IN (${haulRouteId(id)}, ${returnRouteId(id)})`
}

/**
 * Bangun ulang `route.geom` dari ruas jalan (`edges`). Kembalikan jumlah rute (yang diminta) yang
 * gagal jadi LineString utuh.
 */
export async function rebuildRouteGeom(sql: Sql, routeIds?: string[]): Promise<number> {
  const all = routeIds === undefined
  const ids = routeIds ?? []
  await sql`
    UPDATE route r SET geom = sub.g FROM (
      SELECT r2.id,
             ST_LineMerge(ST_Collect(
               CASE WHEN e->>'dir' = 'forward' THEN s.geom ELSE ST_Reverse(s.geom) END
               ORDER BY ord)) AS g
      FROM route r2,
           jsonb_array_elements(r2.edges) WITH ORDINALITY AS x(e, ord)
           JOIN road_segment s ON s.id = x.e->>'edge'
      WHERE ${all} OR r2.id = ANY(${ids})
      GROUP BY r2.id
    ) sub WHERE sub.id = r.id`
  const [broken] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM route
    WHERE (${all} OR id = ANY(${ids})) AND (geom IS NULL OR GeometryType(geom) <> 'LINESTRING')`
  return broken?.n ?? 0
}

/**
 * Demo reset: F1 sampai F5 kembali persis seed (fleet, rute, material area muat, percakapan),
 * fleet buatan dispatcher dinonaktifkan dan yang memakai nama bawaan diberi akhiran kode.
 */
export async function restoreSeedFleets(
  sql: Sql,
  p: {
    fleets: FleetMaster[]
    routes: RouteMaster[]
    loadAreas: { id: string; materialCode: string | null }[]
    /** null = sistem (Demo reset), jadi kartu alat muat tidak menampilkan "Dari" */
    actor: string | null
    at: Date
  },
): Promise<{ deactivated: string[]; renamed: string[] }> {
  const seedIds = p.fleets.map((f) => f.id)
  const seedNames = p.fleets.map((f) => f.name.trim().toLowerCase())

  // penggantian excavator yang masih terbuka: alat muat dan area muat ikut dikembalikan seed di bawah
  await sql`UPDATE loader_replacement SET returned_at = ${p.at}, returned_by = ${p.actor} WHERE returned_at IS NULL`

  const deactivated = await sql<{ id: string }[]>`
    WITH before AS (SELECT id, is_active FROM fleet FOR UPDATE)
    UPDATE fleet f SET is_active = false, updated_at = ${p.at}, updated_by = ${p.actor}
    FROM before b WHERE b.id = f.id AND b.is_active
    RETURNING f.id`
  const renamed = await sql<{ id: string }[]>`
    UPDATE fleet SET name = name || ' (' || id || ')', updated_at = ${p.at}, updated_by = ${p.actor}
    WHERE NOT (id = ANY(${seedIds})) AND lower(btrim(name)) = ANY(${seedNames})
    RETURNING id`
  // nama sementara supaya fleet bawaan yang bertukar nama tidak bentrok index unik saat dikembalikan
  await sql`UPDATE fleet SET name = id || ' ~reset' WHERE id = ANY(${seedIds})`

  const fleetRoutes = p.routes.filter((r) => r.fleet !== null)
  for (const r of fleetRoutes) {
    await sql`
      INSERT INTO route (id, name, kind, fleet_id, from_node, to_node, node_ids, edges, length_m)
      VALUES (${r.id}, ${r.name}, ${r.kind}, ${r.fleet}, ${r.from_node}, ${r.to_node}, ${r.nodes},
              ${sql.json(r.edges as never)}, ${r.length_m})
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name, kind = EXCLUDED.kind, fleet_id = EXCLUDED.fleet_id,
        from_node = EXCLUDED.from_node, to_node = EXCLUDED.to_node, node_ids = EXCLUDED.node_ids,
        edges = EXCLUDED.edges, length_m = EXCLUDED.length_m`
  }
  const broken = await rebuildRouteGeom(
    sql,
    fleetRoutes.map((r) => r.id),
  )
  if (broken > 0) throw new Error(`${broken} rute fleet bawaan gagal dibangun jadi LineString utuh`)

  for (const f of p.fleets) {
    await sql`
      INSERT INTO fleet (id, name, loader_unit_id, material_code, load_geofence_id, dump_geofence_id, haul_route_id,
                         return_route_id, is_active, haul_group, calibration, updated_at, updated_by)
      VALUES (${f.id}, ${f.name}, NULL, ${f.material}, ${f.load_geofence}, ${f.dump_geofence},
              ${f.haul_route}, ${f.return_route}, ${f.active}, ${f.haul_group ?? null}, ${sql.json(f.calibration as never)}, ${p.at}, ${p.actor})
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name, loader_unit_id = EXCLUDED.loader_unit_id, material_code = EXCLUDED.material_code,
        load_geofence_id = EXCLUDED.load_geofence_id, dump_geofence_id = EXCLUDED.dump_geofence_id,
        haul_route_id = EXCLUDED.haul_route_id, return_route_id = EXCLUDED.return_route_id,
        is_active = EXCLUDED.is_active, haul_group = EXCLUDED.haul_group, calibration = EXCLUDED.calibration,
        updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`
  }

  for (const a of p.loadAreas) {
    await sql`
      UPDATE geofence SET material_code = ${a.materialCode}, loader_unit_id = NULL, updated_at = ${p.at}
      WHERE id = ${a.id}`
  }

  for (const f of p.fleets) {
    await sql`
      INSERT INTO conversation (id, kind, fleet_id, title) VALUES (${broadcastId(f.id)}, 'broadcast', ${f.id}, ${f.name})
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, fleet_id = EXCLUDED.fleet_id`
  }

  const nonSeed = (rows: { id: string }[]) =>
    rows
      .map((r) => r.id)
      .filter((id) => !seedIds.includes(id))
      .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  return { deactivated: nonSeed(deactivated), renamed: nonSeed(renamed) }
}

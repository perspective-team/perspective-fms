/** Data geometri site dari DB dalam bentuk GeoJSON (untuk locator, interpreter, dan peta). */
import type { Db, DbTx } from '../client'

/**
 * Jarak maksimal simpul jalan dari tepi geofence (m). Worker baru mencatat buang kalau truk di dalam
 * polygon dan dekat simpul (`interpreter.ts`), jadi simpul jauh tidak berguna.
 */
export const NODE_SNAP_MAX_M = 20

/**
 * Isi `geofence.node_id` area muat/buang dengan simpul jalan terdekat (di dalam polygon atau <= 20 m).
 * Urutan: di dalam dulu, jenis cocok, jarak ke polygon, jarak ke centroid. Tidak ada kandidat = NULL.
 * Tipe lain tidak disentuh (kembali null).
 */
export async function fillGeofenceNode(sql: Db | DbTx, geofenceId: string): Promise<string | null> {
  const [g] = await sql<{ type: string }[]>`SELECT type FROM geofence WHERE id = ${geofenceId}`
  if (!g || (g.type !== 'loading' && g.type !== 'dumping')) return null
  const want = g.type === 'dumping' ? 'dump_point' : 'loading_point'
  const [best] = await sql<{ id: string }[]>`
    SELECT n.id
    FROM road_node n, geofence gf
    WHERE gf.id = ${geofenceId}
      AND ST_DWithin(n.geom::geography, gf.geom::geography, ${NODE_SNAP_MAX_M})
    ORDER BY ST_Contains(gf.geom, n.geom) DESC,
             (n.kind = ${want}) DESC,
             ST_Distance(n.geom::geography, gf.geom::geography),
             ST_Distance(n.geom::geography, ST_Centroid(gf.geom)::geography),
             n.id
    LIMIT 1`
  const nodeId = best?.id ?? null
  await sql`UPDATE geofence SET node_id = ${nodeId} WHERE id = ${geofenceId}`
  return nodeId
}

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
  /** 'site' = jalan bawaan (geometri tetap), 'editor' = digambar di Site Editor */
  source: 'site' | 'editor'
  isActive: boolean
  geometry: { type: 'LineString'; coordinates: number[][] }
}

export type RoadNodeRow = {
  id: string
  kind: string
  name: string
  elevRl: number | null
  source: 'site' | 'editor'
  /** `color` = nama token warna way point dari Site Editor (lihat `WAYPOINT_COLORS`) */
  props: Record<string, unknown>
  geometry: { type: 'Point'; coordinates: [number, number] }
}

export type GeofenceRow = {
  id: string
  name: string
  type: 'loading' | 'dumping' | 'checkpoint' | 'speed_zone' | 'restricted' | 'facility' | 'destination'
  /** Area kerja pemilik kotak destination (cuma diisi untuk tipe `destination`). */
  parentId: string | null
  speedLimitKmh: number | null
  materialCode: string | null
  loaderUnitId: string | null
  nodeId: string | null
  isActive: boolean
  props: Record<string, unknown>
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] }
  /** versi baris: form edit mengirimnya balik, beda = 409 (tidak menimpa admin lain) */
  updatedAt: Date
}

export async function loadRoadSegments(sql: Db | DbTx): Promise<RoadSegmentRow[]> {
  return sql<RoadSegmentRow[]>`
    SELECT id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh, width_m, grade_pct, two_way,
           source, is_active,
           ST_AsGeoJSON(geom)::jsonb AS geometry
    FROM road_segment ORDER BY id`
}

export async function loadRoadNodes(sql: Db | DbTx): Promise<RoadNodeRow[]> {
  return sql<RoadNodeRow[]>`
    SELECT id, kind, name, elev_rl, source, props, ST_AsGeoJSON(geom)::jsonb AS geometry
    FROM road_node ORDER BY id`
}

/** Sidik jari jaringan jalan (jumlah baris + updated_at terbaru ruas dan simpul): berubah tiap jalan diedit. */
export async function roadNetworkKey(sql: Db | DbTx): Promise<string> {
  const [r] = await sql<{ k: string }[]>`
    SELECT concat_ws('|', s.n, s.t, n.n, n.t) AS k
    FROM (SELECT count(*) AS n, max(updated_at) AS t FROM road_segment) s,
         (SELECT count(*) AS n, max(updated_at) AS t FROM road_node) n`
  return r?.k ?? ''
}

/**
 * Rambu batas speed aktif di ruas aktif (worker + simulator).
 * shortcut: offset_m pakai panjang geography, domain pakai proyeksi lokal (beda < 0,1% di skala site); hitung ulang kalau site jauh lebih besar.
 */
export async function loadSpeedSigns(
  sql: Db | DbTx,
): Promise<
  { id: string; segmentId: string; offsetM: number; direction: 'forward' | 'reverse' | 'both'; kmh: number }[]
> {
  return sql`
    SELECT p.id, p.segment_id, p.offset_m::float8 AS offset_m, p.direction, p.speed_limit_kmh::int AS kmh
    FROM road_point p JOIN road_segment s ON s.id = p.segment_id
    WHERE p.kind = 'sign' AND p.sign_type = 'speed_limit' AND p.is_active AND s.is_active
    ORDER BY p.id`
}

export async function loadGeofences(sql: Db): Promise<GeofenceRow[]> {
  return sql<GeofenceRow[]>`
    SELECT id, name, type, parent_id, speed_limit_kmh, material_code, loader_unit_id, node_id, is_active, props, updated_at,
           ST_AsGeoJSON(geom, 7)::jsonb AS geometry
    FROM geofence ORDER BY id`
}

/** ID kotak destination sebuah area kerja: `GF-LZ-01` jadi `GF-DS-LZ-01`. */
export function destinationIdFor(parentId: string): string {
  return `GF-DS-${parentId.slice(3)}`
}

/**
 * Buat atau ganti bentuk kotak destination area kerja dari `fms_destination_box` (rumus satu-satunya, di SQL).
 * Kembali null kalau rumus tidak menghasilkan kotak (tidak ada jalan memotong); kotak lama dibiarkan.
 */
export async function upsertDestinationBox(sql: Db | DbTx, parentId: string): Promise<string | null> {
  const id = destinationIdFor(parentId)
  const rows = await sql<{ id: string }[]>`
    INSERT INTO geofence (id, name, type, parent_id, is_active, props, geom)
    SELECT ${id}, 'Destination ' || g.name, 'destination', g.id, true, '{"source":"auto"}', b
    FROM geofence g, LATERAL fms_destination_box(g.id) b
    WHERE g.id = ${parentId} AND b IS NOT NULL
    ON CONFLICT (id) DO UPDATE SET geom = EXCLUDED.geom, is_active = true, updated_at = now()
    RETURNING id`
  return rows[0]?.id ?? null
}

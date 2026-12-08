import 'server-only'
import { loadRoadNodes } from '@fms/db'
import type { EdgeRef } from '@fms/domain'
import { db, type Tx } from '../../db'

export type SegmentGeoRow = {
  id: string
  roadCode: string
  roadName: string
  kind: string
  fromNode: string
  toNode: string
  lengthM: number
  speedLimitKmh: number
  widthM: number | null
  gradePct: number | null
  twoWay: boolean
  source: 'site' | 'editor'
  isActive: boolean
  /** pernah dipakai rute (fleet, custom, perintah): tidak bisa dihapus */
  used: boolean
  geometry: { type: 'LineString'; coordinates: [number, number][] }
}

/** Semua ruas (aktif dan nonaktif) untuk peta dan editor. */
export async function segmentsGeo(): Promise<SegmentGeoRow[]> {
  return db()<SegmentGeoRow[]>`
    SELECT s.id, s.road_code, s.road_name, s.kind, s.from_node, s.to_node, s.length_m, s.speed_limit_kmh, s.width_m,
           s.grade_pct, s.two_way, s.source, s.is_active,
           EXISTS (SELECT 1 FROM route r WHERE r.edges @> jsonb_build_array(jsonb_build_object('edge', s.id))) AS used,
           ST_AsGeoJSON(s.geom, 7)::jsonb AS geometry
    FROM road_segment s ORDER BY s.road_code, s.id`
}

export async function nodes() {
  return loadRoadNodes(db())
}

/** ID ruas/simpul/STA editor dibuat berurutan: kunci sampai transaksi selesai. */
export async function lockIds(tx: Tx) {
  await tx`SELECT pg_advisory_xact_lock(hashtext('road_id'))`
}

async function nextId(
  tx: Tx,
  table: 'road_segment' | 'road_node' | 'road_point',
  prefix: string,
  pad: number,
) {
  const re = `^${prefix}-(\\d+)$`
  const [r] = await tx<{ n: number }[]>`
    SELECT coalesce(max(substring(id FROM ${re})::int), 0) + 1 AS n FROM ${tx(table)} WHERE id ~ ${re}`
  return `${prefix}-${String(r?.n ?? 1).padStart(pad, '0')}`
}
export const nextSegmentId = (tx: Tx) => nextId(tx, 'road_segment', 'E', 3)
export const nextNodeId = (tx: Tx) => nextId(tx, 'road_node', 'N', 3)
export const nextStaId = (tx: Tx) => nextId(tx, 'road_point', 'STA', 4)

export async function codeExists(tx: Tx, code: string): Promise<boolean> {
  const rows = await tx`SELECT 1 FROM road_segment WHERE road_code = ${code} LIMIT 1`
  return rows.length > 0
}

const line = (coords: [number, number][]) => JSON.stringify({ type: 'LineString', coordinates: coords })

/** Panjang garis (m, geodesik), sama dengan `length_m` yang disimpan. */
export async function lengthOf(tx: Tx, coords: [number, number][]): Promise<number> {
  const [r] = await tx<{ m: number }[]>`
    SELECT ST_Length(ST_SetSRID(ST_GeomFromGeoJSON(${line(coords)}), 4326)::geography) AS m`
  return r?.m ?? 0
}

export async function insertNode(
  tx: Tx,
  n: { id: string; kind: string; name: string; lonlat: [number, number]; actor: string },
) {
  await tx`
    INSERT INTO road_node (id, kind, name, source, created_by, geom)
    VALUES (${n.id}, ${n.kind}, ${n.name}, 'editor', ${n.actor},
            ST_SetSRID(ST_MakePoint(${n.lonlat[0]}, ${n.lonlat[1]}), 4326))`
}

/** Simpul untuk diubah, dikunci sampai transaksi selesai. */
export async function nodeForUpdate(
  tx: Tx,
  id: string,
): Promise<{
  id: string
  kind: string
  name: string
  source: string
  props: Record<string, unknown>
} | null> {
  const [r] = await tx<
    { id: string; kind: string; name: string; source: string; props: Record<string, unknown> }[]
  >`SELECT id, kind, name, source, props FROM road_node WHERE id = ${id} FOR UPDATE`
  return r ?? null
}

/** Ganti props simpul saja (warna way point), posisinya tetap. */
export async function setNodeProps(tx: Tx, nodeId: string, props: Record<string, unknown>) {
  await tx`UPDATE road_node SET props = ${tx.json(props as never)}, updated_at = now() WHERE id = ${nodeId}`
}

/** ID ruas yang menempel di simpul ini (ujung awal atau akhir). */
export async function segmentIdsAtNode(tx: Tx, nodeId: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    SELECT id FROM road_segment WHERE from_node = ${nodeId} OR to_node = ${nodeId} ORDER BY id`
  return rows.map((r) => r.id)
}

/** Posisi + props simpul. Ruas yang menempel ditekuk terpisah (`segmentLinesAtNode`, `setSegmentLine`). */
export async function moveNodeGeom(
  tx: Tx,
  nodeId: string,
  lon: number,
  lat: number,
  props: Record<string, unknown>,
) {
  await tx`
    UPDATE road_node SET geom = ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326),
                         props = ${tx.json(props as never)}, updated_at = now()
    WHERE id = ${nodeId}`
}

/** Garis ruas yang menempel di simpul (untuk ditekuk ikut simpul yang digeser). */
export async function segmentLinesAtNode(
  tx: Tx,
  nodeId: string,
): Promise<{ id: string; fromNode: string; toNode: string; coordinates: [number, number][] }[]> {
  return tx`
    SELECT id, from_node, to_node, (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS coordinates
    FROM road_segment WHERE from_node = ${nodeId} OR to_node = ${nodeId} ORDER BY id FOR UPDATE`
}

/** Posisi kedua simpul ujung ruas (untuk mengunci ujung garis yang diubah). */
export async function segmentEnds(
  tx: Tx,
  id: string,
): Promise<{ from: [number, number]; to: [number, number] } | null> {
  const [r] = await tx<{ fx: number; fy: number; tx: number; ty: number }[]>`
    SELECT ST_X(a.geom)::float8 AS fx, ST_Y(a.geom)::float8 AS fy, ST_X(b.geom)::float8 AS tx, ST_Y(b.geom)::float8 AS ty
    FROM road_segment s JOIN road_node a ON a.id = s.from_node JOIN road_node b ON b.id = s.to_node
    WHERE s.id = ${id}`
  return r ? { from: [r.fx, r.fy], to: [r.tx, r.ty] } : null
}

/** STA manual dan rambu di satu ruas ditaruh ulang di garisnya yang baru (offset dijaga <= panjang). */
export async function replacePointsOnSegment(tx: Tx, id: string) {
  await tx`
    UPDATE road_point p SET
      offset_m = least(p.offset_m, round(ST_Length(s.geom::geography)::numeric, 1)),
      geom = ST_LineInterpolatePoint(
               s.geom,
               CASE WHEN ST_Length(s.geom::geography) = 0 THEN 0
                    ELSE least(p.offset_m::float8 / ST_Length(s.geom::geography), 1) END),
      updated_at = now()
    FROM road_segment s
    WHERE s.id = p.segment_id AND s.id = ${id}`
}

/** Ganti garis ruas, panjangnya dihitung ulang. */
export async function setSegmentLine(tx: Tx, id: string, coords: [number, number][]) {
  await tx`
    UPDATE road_segment SET geom = g.geom, length_m = round(ST_Length(g.geom::geography)::numeric, 1),
           updated_at = now()
    FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON(${line(coords)}), 4326) AS geom) g
    WHERE id = ${id}`
}

/**
 * STA manual dan rambu di ruas yang ikut berubah: offset dijaga tidak melebihi panjang ruas yang baru,
 * lalu titiknya ditaruh ulang di garis baru pada offset itu. Tanpa ini rambu menggantung di posisi lama.
 */
export async function replacePointsAtNode(tx: Tx, nodeId: string) {
  await tx`
    UPDATE road_point p SET
      offset_m = least(p.offset_m, round(ST_Length(s.geom::geography)::numeric, 1)),
      geom = ST_LineInterpolatePoint(
               s.geom,
               CASE WHEN ST_Length(s.geom::geography) = 0 THEN 0
                    ELSE least(p.offset_m::float8 / ST_Length(s.geom::geography), 1) END),
      updated_at = now()
    FROM road_segment s
    WHERE s.id = p.segment_id AND (s.from_node = ${nodeId} OR s.to_node = ${nodeId})`
}

export async function insertSegment(
  tx: Tx,
  s: {
    id: string
    roadCode: string
    roadName: string
    fromNode: string
    toNode: string
    kind: string
    speedLimitKmh: number
    widthM: number | null
    gradePct: number | null
    twoWay: boolean
    source: 'site' | 'editor'
    isActive: boolean
    coordinates: [number, number][]
    actor: string
  },
) {
  await tx`
    WITH g AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON(${line(s.coordinates)}), 4326) AS geom)
    INSERT INTO road_segment (id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh, width_m,
                              grade_pct, two_way, source, is_active, created_by, geom)
    SELECT ${s.id}, ${s.roadCode}, ${s.roadName}, ${s.fromNode}, ${s.toNode}, ${s.kind},
           round(ST_Length(g.geom::geography)::numeric, 1), ${s.speedLimitKmh}, ${s.widthM}, ${s.gradePct}, ${s.twoWay},
           ${s.source}, ${s.isActive}, ${s.actor}, g.geom
    FROM g`
}

export type SegmentRow = {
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
  source: 'site' | 'editor'
  isActive: boolean
  coordinates: [number, number][]
}

export async function segmentForUpdate(tx: Tx, id: string): Promise<SegmentRow | null> {
  const [r] = await tx<SegmentRow[]>`
    SELECT id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh, width_m, grade_pct, two_way,
           source, is_active, (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS coordinates
    FROM road_segment WHERE id = ${id} FOR UPDATE`
  return r ?? null
}

/** Potongan pertama ruas yang dipecah: geometri + simpul akhir baru. Kembali panjang barunya (m). */
export async function shortenSegment(tx: Tx, id: string, coords: [number, number][], toNode: string) {
  const [r] = await tx<{ lengthM: number }[]>`
    UPDATE road_segment SET geom = g.geom, to_node = ${toNode},
           length_m = round(ST_Length(g.geom::geography)::numeric, 1), updated_at = now()
    FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON(${line(coords)}), 4326) AS geom) g
    WHERE id = ${id} RETURNING length_m`
  return r?.lengthM ?? 0
}

/** Titik di jalan (STA manual, rambu) yang lewat titik potong pindah ke potongan baru. */
export async function movePoints(tx: Tx, fromId: string, toId: string, cutM: number) {
  await tx`
    UPDATE road_point SET segment_id = ${toId}, offset_m = greatest(offset_m - ${cutM}, 0), updated_at = now()
    WHERE segment_id = ${fromId} AND offset_m > ${cutM}`
}

export type RouteEdgesRow = { id: string; fromNode: string; toNode: string; edges: EdgeRef[] }

export async function routesUsing(tx: Tx, edgeId: string): Promise<RouteEdgesRow[]> {
  return tx<RouteEdgesRow[]>`
    SELECT id, from_node, to_node, edges FROM route
    WHERE edges @> ${tx.json([{ edge: edgeId }] as never)} ORDER BY id`
}

export async function updateRouteEdges(
  tx: Tx,
  r: { id: string; edges: EdgeRef[]; nodeIds: string[]; lengthM: number },
) {
  await tx`
    UPDATE route SET edges = ${tx.json(r.edges as never)}, node_ids = ${r.nodeIds}, length_m = ${r.lengthM}
    WHERE id = ${r.id}`
}

/** Nama fleet aktif yang rute haul/return-nya lewat ruas ini (null kalau tidak ada). */
export async function activeFleetUsing(tx: Tx, edgeId: string): Promise<string | null> {
  const [r] = await tx<{ name: string }[]>`
    SELECT f.name FROM fleet f JOIN route r ON r.id IN (f.haul_route_id, f.return_route_id)
    WHERE f.is_active AND r.edges @> ${tx.json([{ edge: edgeId }] as never)}
    ORDER BY f.id LIMIT 1`
  return r?.name ?? null
}

export async function usedByRoute(tx: Tx, edgeId: string): Promise<boolean> {
  const rows = await tx`SELECT 1 FROM route WHERE edges @> ${tx.json([{ edge: edgeId }] as never)} LIMIT 1`
  return rows.length > 0
}

const COLS = {
  roadName: 'road_name',
  kind: 'kind',
  speedLimitKmh: 'speed_limit_kmh',
  widthM: 'width_m',
  twoWay: 'two_way',
  isActive: 'is_active',
} as const

export async function updateSegment(tx: Tx, id: string, patch: Partial<Record<keyof typeof COLS, unknown>>) {
  const set: Record<string, unknown> = { updated_at: new Date() }
  for (const [k, col] of Object.entries(COLS)) {
    const v = patch[k as keyof typeof COLS]
    if (v !== undefined) set[col] = v
  }
  await tx`UPDATE road_segment SET ${tx(set as never)} WHERE id = ${id}`
}

/** Hapus ruas editor + titiknya + simpul editor yang jadi yatim (tidak dipakai ruas, geofence, atau rute). */
export async function deleteSegment(tx: Tx, id: string) {
  await tx`DELETE FROM road_point WHERE segment_id = ${id}`
  const [s] = await tx<{ fromNode: string; toNode: string }[]>`
    DELETE FROM road_segment WHERE id = ${id} RETURNING from_node, to_node`
  if (!s) return
  await tx`
    DELETE FROM road_node n
    WHERE n.id IN (${s.fromNode}, ${s.toNode}) AND n.source = 'editor'
      AND NOT EXISTS (SELECT 1 FROM road_segment x WHERE x.from_node = n.id OR x.to_node = n.id)
      AND NOT EXISTS (SELECT 1 FROM geofence g WHERE g.node_id = n.id)
      AND NOT EXISTS (SELECT 1 FROM route r WHERE r.from_node = n.id OR r.to_node = n.id)`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
  entity: 'road_segment' | 'road_node' = 'road_segment',
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, ${entity}, ${id}, ${tx.json(data as never)})`
}

// ------------------------------------------------- titik di jalan (STA manual; rambu menyusul di S5)

/** Ruas aktif terdekat <= `maxM` dari titik: posisi tempel di ruas dan jaraknya dari from_node (m). */
export async function nearestSegment(tx: Tx, lon: number, lat: number, maxM: number) {
  const [r] = await tx<
    { segmentId: string; roadCode: string; offsetM: number; lon: number; lat: number; distM: number }[]
  >`
    WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326) AS g),
    s AS (
      SELECT s.id, s.road_code, s.length_m, s.geom, ST_LineLocatePoint(s.geom, p.g) AS f,
             ST_Distance(s.geom::geography, p.g::geography) AS d
      FROM road_segment s, p
      WHERE s.is_active AND ST_DWithin(s.geom::geography, p.g::geography, ${maxM})
      ORDER BY d, s.id LIMIT 1
    )
    SELECT id AS segment_id, road_code, round((f * length_m)::numeric, 1)::float8 AS offset_m,
           ST_X(ST_LineInterpolatePoint(geom, f)) AS lon, ST_Y(ST_LineInterpolatePoint(geom, f)) AS lat,
           d::float8 AS dist_m
    FROM s`
  return r ?? null
}

/** Ruas satu kode jalan (bentuk `StaSegment` domain) untuk chainage. */
export async function roadChainSegments(tx: Tx, roadCode: string) {
  return tx<
    {
      id: string
      road: string
      from_node: string
      to_node: string
      coordinates: [number, number][]
      active: boolean
    }[]
  >`
    SELECT id, road_code AS road, from_node, to_node, is_active AS active,
           (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS coordinates
    FROM road_segment WHERE road_code = ${roadCode}`
}

export async function insertSta(
  tx: Tx,
  p: {
    id: string
    segmentId: string
    offsetM: number
    label: string
    lon: number
    lat: number
    actor: string
    source?: 'editor' | 'dxf'
    props?: Record<string, unknown>
  },
) {
  await tx`
    INSERT INTO road_point (id, kind, segment_id, offset_m, direction, label, source, props, created_by, geom)
    VALUES (${p.id}, 'sta', ${p.segmentId}, ${p.offsetM}, 'both', ${p.label}, ${p.source ?? 'editor'},
            ${tx.json((p.props ?? {}) as never)}, ${p.actor}, ST_SetSRID(ST_MakePoint(${p.lon}, ${p.lat}), 4326))`
}

/**
 * Kunci alami titik di jalan: titik aktif sejenis (dan jenis rambu sama) di ruas yang sama dalam 1 m.
 * Dipanggil di bawah `lockIds`, jadi tanpa race. Import ulang DXF dan retry jadi no-op (#35).
 */
export async function samePointAt(
  tx: Tx,
  p: { segmentId: string; offsetM: number; kind: 'sign' | 'sta'; signType: string | null },
): Promise<{ id: string; label: string | null } | null> {
  const [r] = await tx<{ id: string; label: string | null }[]>`
    SELECT id, label FROM road_point
    WHERE segment_id = ${p.segmentId} AND kind = ${p.kind} AND is_active
      AND sign_type IS NOT DISTINCT FROM ${p.signType}::text AND abs(offset_m - ${p.offsetM}) <= 1
    ORDER BY abs(offset_m - ${p.offsetM}), id LIMIT 1`
  return r ?? null
}

// ------------------------------------------------- rambu

export const nextSignId = (tx: Tx) => nextId(tx, 'road_point', 'RS', 4)

export type SignDirection = 'forward' | 'reverse' | 'both'

export async function insertSign(
  tx: Tx,
  p: {
    id: string
    segmentId: string
    offsetM: number
    signType: string
    speedLimitKmh: number | null
    label: string | null
    direction: SignDirection
    source: 'editor' | 'dxf'
    props: Record<string, unknown>
    lon: number
    lat: number
    actor: string
  },
) {
  await tx`
    INSERT INTO road_point (id, kind, segment_id, offset_m, direction, sign_type, speed_limit_kmh, label, source, props,
                            created_by, geom)
    VALUES (${p.id}, 'sign', ${p.segmentId}, ${p.offsetM}, ${p.direction}, ${p.signType}, ${p.speedLimitKmh},
            ${p.label}, ${p.source}, ${tx.json(p.props as never)}, ${p.actor},
            ST_SetSRID(ST_MakePoint(${p.lon}, ${p.lat}), 4326))`
}

export type SignRow = {
  id: string
  signType: string
  speedLimitKmh: number | null
  label: string | null
  direction: SignDirection
  /** arah jalan saat melewati rambu (derajat kompas); null untuk dua arah */
  bearing: number | null
  segmentId: string
  road: string
  fromNode: string
  toNode: string
  source: 'editor' | 'dxf'
  lon: number
  lat: number
}

/** Rambu aktif di ruas aktif, dengan arah lintasan di titik rambu (ruas +-5 m, +180 untuk arah balik). */
export async function listSigns(): Promise<SignRow[]> {
  return db()<SignRow[]>`
    WITH p AS (
      SELECT p.*, s.road_code, s.from_node, s.to_node, s.geom AS sgeom, s.length_m,
             ST_LineLocatePoint(s.geom, p.geom) AS f
      FROM road_point p JOIN road_segment s ON s.id = p.segment_id
      WHERE p.kind = 'sign' AND p.is_active AND s.is_active
    )
    SELECT id, sign_type, speed_limit_kmh::int AS speed_limit_kmh, label, direction, segment_id, road_code AS road,
           from_node, to_node, source, ST_X(geom) AS lon, ST_Y(geom) AS lat,
           CASE WHEN direction = 'both' THEN NULL ELSE
             mod(degrees(ST_Azimuth(
               ST_LineInterpolatePoint(sgeom, greatest(f - 5 / greatest(length_m, 1), 0))::geography,
               ST_LineInterpolatePoint(sgeom, least(f + 5 / greatest(length_m, 1), 1))::geography
             ))::numeric + CASE WHEN direction = 'reverse' THEN 180 ELSE 0 END, 360)::float8
           END AS bearing
    FROM p ORDER BY road_code, id`
}

/** Rambu batas speed aktif di ruas tertentu (bentuk `SpeedSign` + label/sumber), untuk meneruskan batas saat ruas dipecah. */
export async function speedSignsOn(tx: Tx, segmentIds: string[]) {
  return tx<
    {
      id: string
      segmentId: string
      offsetM: number
      direction: SignDirection
      kmh: number
      label: string | null
      source: 'editor' | 'dxf'
    }[]
  >`
    SELECT id, segment_id, offset_m::float8 AS offset_m, direction, speed_limit_kmh::int AS kmh, label, source
    FROM road_point
    WHERE kind = 'sign' AND sign_type = 'speed_limit' AND is_active AND segment_id = ANY(${segmentIds})`
}

export type SignForUpdate = {
  segmentId: string
  signType: string
  speedLimitKmh: number | null
  label: string | null
}

export async function signForUpdate(tx: Tx, id: string): Promise<SignForUpdate | null> {
  const [r] = await tx<SignForUpdate[]>`
    SELECT segment_id, sign_type, speed_limit_kmh::int AS speed_limit_kmh, label
    FROM road_point WHERE id = ${id} AND kind = 'sign' FOR UPDATE`
  return r ?? null
}

const SIGN_COLS = {
  signType: 'sign_type',
  speedLimitKmh: 'speed_limit_kmh',
  label: 'label',
  direction: 'direction',
  isActive: 'is_active',
} as const

export async function updateSign(
  tx: Tx,
  id: string,
  patch: Partial<Record<keyof typeof SIGN_COLS, unknown>>,
) {
  const set: Record<string, unknown> = { updated_at: new Date() }
  for (const [k, col] of Object.entries(SIGN_COLS)) {
    const v = patch[k as keyof typeof SIGN_COLS]
    if (v !== undefined) set[col] = v
  }
  await tx`UPDATE road_point SET ${tx(set as never)} WHERE id = ${id}`
}

/** Koordinat gambar CAD (`epsg`, mis. UTM 50S) ke WGS84, satu query untuk semua titik, urutan dijaga. */
export async function toWgs84(
  tx: Tx,
  points: { x: number; y: number }[],
  epsg: number,
): Promise<{ lon: number; lat: number }[]> {
  return tx<{ lon: number; lat: number }[]>`
    SELECT ST_X(g) AS lon, ST_Y(g) AS lat
    FROM unnest(${points.map((p) => p.x)}::float8[], ${points.map((p) => p.y)}::float8[]) WITH ORDINALITY AS t(x, y, n),
         LATERAL ST_Transform(ST_SetSRID(ST_MakePoint(t.x, t.y), ${epsg}::int), 4326) AS g
    ORDER BY t.n`
}

/** Pemetaan blok CAD ke jenis rambu dari import DXF sebelumnya (yang terbaru per nama blok). */
export async function dxfBlockMappings(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx<{ block: string; signType: string }[]>`
    SELECT DISTINCT ON (props->>'block') props->>'block' AS block, sign_type
    FROM road_point WHERE source = 'dxf' AND kind = 'sign' AND props->>'block' IS NOT NULL
    ORDER BY props->>'block', created_at DESC`
  return new Map(rows.map((r) => [r.block, r.signType]))
}

export async function deleteSign(tx: Tx, id: string) {
  await tx`DELETE FROM road_point WHERE id = ${id} AND kind = 'sign'`
}

export type StaRow = {
  id: string
  label: string
  segmentId: string
  road: string
  offsetM: number
  isActive: boolean
  lon: number
  lat: number
}

export async function listSta(): Promise<StaRow[]> {
  return db()<StaRow[]>`
    SELECT p.id, p.label, p.segment_id, s.road_code AS road, p.offset_m, p.is_active,
           ST_X(p.geom) AS lon, ST_Y(p.geom) AS lat
    FROM road_point p JOIN road_segment s ON s.id = p.segment_id
    WHERE p.kind = 'sta' ORDER BY s.road_code, p.id`
}

export async function staSegment(tx: Tx, id: string): Promise<string | null> {
  const [r] = await tx<{ segmentId: string }[]>`
    SELECT segment_id FROM road_point WHERE id = ${id} AND kind = 'sta' FOR UPDATE`
  return r?.segmentId ?? null
}

export async function updateSta(tx: Tx, id: string, patch: { label?: string; isActive?: boolean }) {
  const set: Record<string, unknown> = { updated_at: new Date() }
  if (patch.label !== undefined) set.label = patch.label
  if (patch.isActive !== undefined) set.is_active = patch.isActive
  await tx`UPDATE road_point SET ${tx(set as never)} WHERE id = ${id}`
}

export async function deleteSta(tx: Tx, id: string) {
  await tx`DELETE FROM road_point WHERE id = ${id}`
}

/** Simpul yang wajib tetap terjangkau: simpul site + simpul area kerja/fasilitas geofence aktif. */
export async function keyNodeIds(tx: Tx): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    SELECT id FROM road_node WHERE source = 'site'
    UNION SELECT node_id FROM geofence WHERE node_id IS NOT NULL AND is_active
    ORDER BY 1`
  return rows.map((r) => r.id)
}

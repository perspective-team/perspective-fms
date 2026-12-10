import 'server-only'
import { loadGeofences, NODE_SNAP_MAX_M, urgentProgress } from '@fms/db'
import { db, type Tx } from '../../db'
import type { CreateGeofenceInput, UpdateGeofenceInput } from './geofences.schema'

export async function list() {
  return loadGeofences(db())
}

/** Capaian request material (ritase + volume sejak dinyalakan) per id. */
export async function progressOf(ids: string[]) {
  return urgentProgress(db(), ids)
}

/** Baris yang akan diubah/dihapus, dikunci sampai transaksi selesai (cek versi tanpa balapan). */
export async function findForUpdate(tx: Tx, id: string) {
  const [r] = await tx<
    {
      id: string
      type: string
      name: string
      props: Record<string, unknown>
      materialCode: string | null
      loaderUnitId: string | null
      isActive: boolean
      parentId: string | null
      nodeId: string | null
      centroidLon: number
      centroidLat: number
      updatedAt: Date
    }[]
  >`SELECT id, type, name, props, material_code, loader_unit_id, is_active, parent_id, node_id, updated_at,
          ST_X(ST_Centroid(geom))::float8 AS centroid_lon, ST_Y(ST_Centroid(geom))::float8 AS centroid_lat
   FROM geofence WHERE id = ${id} FOR UPDATE`
  return r ?? null
}

/**
 * Ruas aktif yang lewat di dalam area kerja tanpa simpul di dekatnya: yang paling dekat titik tengah area,
 * dan jarak (m dari from_node) titik di ruas itu yang paling dekat titik tengah. Dipakai untuk menaruh
 * titik muat/buang baru di tengah ruas (area ditaruh di tengah road, bukan di ujungnya).
 */
export async function roadThroughArea(
  tx: Tx,
  id: string,
): Promise<{ edgeId: string; atM: number; lengthM: number } | null> {
  const [r] = await tx<{ edgeId: string; atM: number; lengthM: number }[]>`
    SELECT s.id AS edge_id,
           ST_LineLocatePoint(s.geom, ST_Centroid(g.geom)) * ST_Length(s.geom::geography) AS at_m,
           ST_Length(s.geom::geography) AS length_m
    FROM geofence g JOIN road_segment s ON s.is_active AND ST_Intersects(s.geom, g.geom)
    WHERE g.id = ${id}
    ORDER BY ST_Distance(s.geom::geography, ST_Centroid(g.geom)::geography), s.id
    LIMIT 1`
  return r ?? null
}

/** Titik tengah area sesudah diubah (dalam transaksi yang sama). */
export async function centroidOf(tx: Tx, id: string): Promise<{ lon: number; lat: number } | null> {
  const [r] = await tx<{ lon: number; lat: number }[]>`
    SELECT ST_X(ST_Centroid(geom))::float8 AS lon, ST_Y(ST_Centroid(geom))::float8 AS lat
    FROM geofence WHERE id = ${id}`
  return r ?? null
}

/**
 * Titik henti area kerja yang boleh ikut digeser bersama area-nya: titik muat/buang (ujung jalan masuk area),
 * atau simpul buntu (cuma satu ruas), dan masih di dalam atau <= 20 m dari area (dipanggil sebelum area diubah). Persimpangan di jalan utama tidak ikut, supaya menggeser area tidak
 * membengkokkan jalan angkut. Juga tidak ikut kalau simpul itu titik henti area kerja aktif lain.
 */
export async function movableStopNode(
  tx: Tx,
  nodeId: string,
  geofenceId: string,
): Promise<{ lon: number; lat: number } | null> {
  const [r] = await tx<{ lon: number; lat: number }[]>`
    SELECT ST_X(n.geom)::float8 AS lon, ST_Y(n.geom)::float8 AS lat
    FROM road_node n
    WHERE n.id = ${nodeId}
      -- masih di dalam atau dekat area sebelum digeser: titik yang sudah dipindah keluar sendiri tidak ditarik
      AND EXISTS (SELECT 1 FROM geofence g WHERE g.id = ${geofenceId}
                    AND ST_DWithin(n.geom::geography, g.geom::geography, ${NODE_SNAP_MAX_M}))
      AND (n.kind IN ('dump_point', 'loading_point')
           OR (SELECT count(*) FROM road_segment s WHERE s.from_node = n.id OR s.to_node = n.id) <= 1)
      AND NOT EXISTS (SELECT 1 FROM geofence o
                      WHERE o.node_id = n.id AND o.id <> ${geofenceId} AND o.is_active
                        AND o.type IN ('loading', 'dumping'))`
  return r ?? null
}

/**
 * Titik henti pilihan admin: disimpan (dan ditandai `props.nodeManual`) kalau simpul road itu ada dan di dalam
 * area atau paling jauh `NODE_SNAP_MAX_M` (aturan sama dengan pilihan otomatis). false = tidak disimpan.
 */
export async function pinNode(tx: Tx, id: string, nodeId: string): Promise<boolean> {
  const rows = await tx`
    UPDATE geofence g SET node_id = n.id, props = g.props || '{"nodeManual": true}'::jsonb
    FROM road_node n
    WHERE g.id = ${id} AND n.id = ${nodeId}
      AND ST_DWithin(n.geom::geography, g.geom::geography, ${NODE_SNAP_MAX_M})
    RETURNING g.id`
  return rows.length > 0
}

/** Titik henti kembali dipilih otomatis (tanda pilihan admin dibuang). */
export async function unpinNode(tx: Tx, id: string) {
  await tx`UPDATE geofence SET props = props - 'nodeManual' WHERE id = ${id}`
}

/** Area kerja calon pemilik kotak destination. */
export async function parentOf(tx: Tx, id: string) {
  const [r] = await tx<{ id: string; type: string; name: string }[]>`
    SELECT id, type, name FROM geofence WHERE id = ${id}`
  return r ?? null
}

export async function hasDestination(tx: Tx, parentId: string): Promise<boolean> {
  const rows = await tx`SELECT 1 FROM geofence WHERE type = 'destination' AND parent_id = ${parentId}`
  return rows.length > 0
}

/**
 * Kotak destination digambar user: bagian yang menimpa area kerjanya dipotong. Hasil potongan (null kalau
 * habis), jaraknya ke area kerja (m), dan apakah menimpa area kerja aktif lain (> 1 m2).
 */
export async function fitDestination(
  tx: Tx,
  geometry: unknown,
  parentId: string,
): Promise<{ geometry: object | null; gapM: number; overlaps: boolean }> {
  const [r] = await tx<{ geometry: object | null; gapM: number | null; overlaps: boolean }[]>`
    WITH c AS (
      SELECT ST_Multi(ST_CollectionExtract(ST_Difference(
               ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326), p.geom), 3)) AS g, p.geom AS w
      FROM geofence p WHERE p.id = ${parentId}
    )
    SELECT CASE WHEN ST_IsEmpty(g) THEN NULL ELSE ST_AsGeoJSON(g, 7)::jsonb END AS geometry,
           ST_Distance(g::geography, w::geography) AS gap_m,
           EXISTS (SELECT 1 FROM geofence o
                   WHERE o.type IN ('loading', 'dumping') AND o.is_active AND o.id <> ${parentId}
                     AND ST_Intersects(o.geom, c.g) AND ST_Area(ST_Intersection(o.geom, c.g)::geography) > 1) AS overlaps
    FROM c`
  return { geometry: r?.geometry ?? null, gapM: r?.gapM ?? 0, overlaps: r?.overlaps === true }
}

/**
 * Area kerja berubah: kotak destination-nya satu grup, jadi ikut digeser sejauh titik tengah area pindah,
 * lalu dipotong dengan bentuk baru (kalau masih tersisa). `fromLon`/`fromLat` = titik tengah sebelum update.
 * Area cuma diubah bentuknya (titik tengah hampir tetap) = pergeseran nol, sama dengan dipotong saja.
 * Hasil: nama area kerja aktif lain yang ditimpa kotak di posisi barunya (> 1 m2), null kalau aman.
 * Pemanggil wajib membatalkan transaksi kalau tidak null, aturannya sama dengan `fitDestination`.
 */
export async function moveDestination(
  tx: Tx,
  parentId: string,
  fromLon: number,
  fromLat: number,
): Promise<string | null> {
  const [r] = await tx<{ hit: string | null }[]>`
    WITH moved AS (
      UPDATE geofence d SET
        geom = ST_Multi(ST_CollectionExtract(ST_Difference(ST_Translate(d.geom, ST_X(ST_Centroid(w.geom)) - ${fromLon}, ST_Y(ST_Centroid(w.geom)) - ${fromLat}), w.geom), 3)),
        updated_at = now()
      FROM geofence w
      WHERE w.id = ${parentId} AND d.parent_id = w.id AND d.type = 'destination'
        AND NOT ST_IsEmpty(ST_CollectionExtract(ST_Difference(ST_Translate(d.geom, ST_X(ST_Centroid(w.geom)) - ${fromLon}, ST_Y(ST_Centroid(w.geom)) - ${fromLat}), w.geom), 3))
      RETURNING d.geom, d.is_active
    )
    SELECT (SELECT o.name FROM geofence o, moved m
            WHERE m.is_active AND o.type IN ('loading', 'dumping') AND o.is_active AND o.id <> ${parentId}
              AND ST_Intersects(o.geom, m.geom) AND ST_Area(ST_Intersection(o.geom, m.geom)::geography) > 1
            ORDER BY o.name LIMIT 1) AS hit`
  return r?.hit ?? null
}

/**
 * Request material dimatikan: kotak destination lama (yang dinonaktifkan waktu urgent dinyalakan) aktif lagi
 * dengan bentuknya sendiri. `none` = area ini belum pernah punya kotak; `overlap` = kotak lama menimpa area kerja
 * aktif lain, jadi dibiarkan nonaktif (admin pakai Buat ulang dari jalan masuk atau edit kotaknya).
 */
export async function reactivateDestination(
  tx: Tx,
  parentId: string,
): Promise<'reactivated' | 'overlap' | 'none'> {
  const [r] = await tx<{ found: boolean; hit: boolean; done: boolean }[]>`
    WITH d AS (SELECT id, geom FROM geofence WHERE type = 'destination' AND parent_id = ${parentId}),
    hit AS (
      SELECT 1 FROM geofence o, d
      WHERE o.type IN ('loading', 'dumping') AND o.is_active AND o.id <> ${parentId}
        AND ST_Intersects(o.geom, d.geom) AND ST_Area(ST_Intersection(o.geom, d.geom)::geography) > 1
    ),
    up AS (
      UPDATE geofence g SET is_active = true, updated_at = now() FROM d
      WHERE g.id = d.id AND NOT EXISTS (SELECT 1 FROM hit) RETURNING g.id
    )
    SELECT EXISTS (SELECT 1 FROM d) AS found, EXISTS (SELECT 1 FROM hit) AS hit, EXISTS (SELECT 1 FROM up) AS done`
  if (!r?.found) return 'none'
  return r.done ? 'reactivated' : 'overlap'
}

/** Area kerja jadi tipe lain: kotak destination dinonaktifkan (tidak dihapus, riwayat keluar-masuk tetap). */
export async function deactivateDestination(tx: Tx, parentId: string): Promise<string | null> {
  const [r] = await tx<{ id: string }[]>`
    UPDATE geofence SET is_active = false, updated_at = now()
    WHERE type = 'destination' AND parent_id = ${parentId} RETURNING id`
  return r?.id ?? null
}

/** Nama fleet aktif yang memakai geofence ini sebagai area muat atau buang, null kalau tidak ada. */
export async function activeFleetUsing(tx: Tx, id: string): Promise<string | null> {
  const [r] = await tx<{ name: string }[]>`
    SELECT name FROM fleet WHERE is_active AND (load_geofence_id = ${id} OR dump_geofence_id = ${id})
    ORDER BY id LIMIT 1`
  return r?.name ?? null
}

/** Nomor urut berikutnya untuk prefix (GF-RZ-01, GF-RZ-02, ...). ID non-angka dari seed diabaikan. */
export async function nextId(tx: Tx, prefix: string): Promise<string> {
  // dua simpan barengan jangan dapat nomor sama: kunci sampai transaksi selesai (#43)
  await tx`SELECT pg_advisory_xact_lock(hashtext('geofence_id'))`
  const [r] = await tx<{ n: number }[]>`
    SELECT coalesce(max(substring(id FROM ${`^${prefix}-(\\d+)$`})::int), 0) + 1 AS n
    FROM geofence WHERE id ~ ${`^${prefix}-\\d+$`}`
  return `${prefix}-${String(r?.n ?? 1).padStart(2, '0')}`
}

/** `ST_IsValid` di DB, supaya polygon yang menyilang sendiri tidak masuk. */
export async function isValidPolygon(tx: Tx, geometry: unknown): Promise<boolean> {
  const [r] = await tx<{ ok: boolean }[]>`
    SELECT ST_IsValid(ST_GeomFromGeoJSON(${JSON.stringify(geometry)})) AS ok`
  return r?.ok === true
}

export async function materialExists(tx: Tx, code: string): Promise<boolean> {
  const rows = await tx`SELECT 1 FROM material WHERE code = ${code}`
  return rows.length > 0
}

export async function insert(
  tx: Tx,
  id: string,
  g: CreateGeofenceInput,
  props: Record<string, unknown>,
  actor: string,
) {
  await tx`
    INSERT INTO geofence (id, name, type, parent_id, speed_limit_kmh, material_code, loader_unit_id, is_active, props, geom, created_by)
    VALUES (${id}, ${g.name}, ${g.type}, ${g.parentId}, ${g.speedLimitKmh}, ${g.materialCode}, ${g.loaderUnitId}, ${g.isActive},
            ${tx.json(props as never)}, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(g.geometry)}), 4326)), ${actor})`
}

export async function update(
  tx: Tx,
  id: string,
  p: UpdateGeofenceInput,
  props: Record<string, unknown> | null,
) {
  const keep = (v: unknown) => v === undefined
  const [r] = await tx<{ id: string; updatedAt: Date }[]>`
    UPDATE geofence SET
      name = coalesce(${p.name ?? null}, name),
      type = coalesce(${p.type ?? null}, type),
      is_active = coalesce(${p.isActive ?? null}, is_active),
      speed_limit_kmh = CASE WHEN ${keep(p.speedLimitKmh)} THEN speed_limit_kmh ELSE ${p.speedLimitKmh ?? null}::smallint END,
      material_code = CASE WHEN ${keep(p.materialCode)} THEN material_code ELSE ${p.materialCode ?? null} END,
      loader_unit_id = CASE WHEN ${keep(p.loaderUnitId)} THEN loader_unit_id ELSE ${p.loaderUnitId ?? null} END,
      props = CASE WHEN ${props === null} THEN props ELSE ${tx.json((props ?? {}) as never)} END,
      geom = CASE WHEN ${keep(p.geometry)} THEN geom
             ELSE ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(p.geometry ?? null)}), 4326)) END,
      updated_at = now()
    WHERE id = ${id} RETURNING id, updated_at`
  return r ?? null
}

/** Sudah dipakai data operasional? Kalau ya, geofence tidak boleh dihapus (cuma dinonaktifkan). */ export async function isReferenced(
  tx: Tx,
  id: string,
): Promise<boolean> {
  const [r] = await tx<{ used: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM geofence_event WHERE geofence_id = ${id})
        -- kotak destination ikut terhapus (CASCADE), tapi riwayatnya tidak: cek juga
        OR EXISTS (SELECT 1 FROM geofence_event e JOIN geofence d ON d.id = e.geofence_id
                   WHERE d.parent_id = ${id} AND d.type = 'destination')
        OR EXISTS (SELECT 1 FROM cycle WHERE load_geofence_id = ${id} OR dump_geofence_id = ${id})
        OR EXISTS (SELECT 1 FROM fleet WHERE load_geofence_id = ${id} OR dump_geofence_id = ${id}) AS used`
  return r?.used === true
}

export async function remove(tx: Tx, id: string) {
  await tx`DELETE FROM geofence WHERE id = ${id}`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'geofence', ${id}, ${tx.json(data as never)})`
}

/** Fleet aktif yang dikunci ke front ini (Setting fleet). */
export async function activeFleetIdsAtFront(tx: Tx, geofenceId: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    SELECT id FROM fleet WHERE is_active AND load_geofence_id = ${geofenceId} ORDER BY id`
  return rows.map((r) => r.id)
}

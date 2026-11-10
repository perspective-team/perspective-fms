import 'server-only'
import { loadGeofences } from '@fms/db'
import { db, type Tx } from '../../db'
import type { CreateGeofenceInput, UpdateGeofenceInput } from './geofences.schema'

export async function list() {
  return loadGeofences(db())
}

export async function findOne(id: string) {
  const [r] = await db()<
    {
      id: string
      type: string
      props: Record<string, unknown>
      loaderUnitId: string | null
      isActive: boolean
    }[]
  >`SELECT id, type, props, loader_unit_id, is_active FROM geofence WHERE id = ${id}`
  return r ?? null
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
    INSERT INTO geofence (id, name, type, speed_limit_kmh, material_code, loader_unit_id, is_active, props, geom, created_by)
    VALUES (${id}, ${g.name}, ${g.type}, ${g.speedLimitKmh}, ${g.materialCode}, ${g.loaderUnitId}, ${g.isActive},
            ${tx.json(props as never)}, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(g.geometry)}), 4326)), ${actor})`
}

export async function update(
  tx: Tx,
  id: string,
  p: UpdateGeofenceInput,
  props: Record<string, unknown> | null,
) {
  const keep = (v: unknown) => v === undefined
  const [r] = await tx<{ id: string }[]>`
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
    WHERE id = ${id} RETURNING id`
  return r ?? null
}

/** Sudah dipakai data operasional? Kalau ya, geofence tidak boleh dihapus (cuma dinonaktifkan). */
export async function isReferenced(tx: Tx, id: string): Promise<boolean> {
  const [r] = await tx<{ used: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM geofence_event WHERE geofence_id = ${id})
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

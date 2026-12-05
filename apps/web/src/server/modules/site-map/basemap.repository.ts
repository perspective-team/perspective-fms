import 'server-only'
import type { BasemapErrorCode, BasemapStatus } from '@fms/shared'
import { db, type Tx } from '../../db'

type Bounds = [number, number, number, number]

export type BasemapDbRow = {
  id: string
  name: string
  sourceName: string
  sourceKind: 'pdf' | 'tiff'
  sourceBytes: number
  partsTotal: number
  status: BasemapStatus
  errorCode: BasemapErrorCode | null
  bounds: Bounds | null
  minZoom: number | null
  maxZoom: number | null
  tilesBytes: number | null
  isActive: boolean
  createdBy: string
  createdAt: Date
  processedAt: Date | null
}

const COLS = (sql: Tx | ReturnType<typeof db>) => sql`
  id, name, source_name, source_kind, source_bytes::float8 AS source_bytes, parts_total, status, error_code,
  CASE WHEN bounds IS NULL THEN NULL
       ELSE jsonb_build_array(ST_XMin(bounds), ST_YMin(bounds), ST_XMax(bounds), ST_YMax(bounds)) END AS bounds,
  min_zoom, max_zoom, tiles_bytes::float8 AS tiles_bytes, is_active, created_by, created_at, processed_at`

export async function insertUpload(
  tx: Tx,
  r: {
    name: string
    sourceName: string
    sourceKind: 'pdf' | 'tiff'
    bytes: number
    partsTotal: number
    actor: string
  },
): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO site_basemap (id, name, source_name, source_kind, source_bytes, parts_total, status, created_by)
    VALUES ('BM-' || lpad(nextval('site_basemap_seq')::text, 4, '0'), ${r.name}, ${r.sourceName}, ${r.sourceKind},
            ${r.bytes}, ${r.partsTotal}, 'uploading', ${r.actor})
    RETURNING id`
  if (!row) throw new Error('insert site_basemap tanpa hasil')
  return row.id
}

export async function find(id: string): Promise<BasemapDbRow | null> {
  const sql = db()
  const [row] = await sql<BasemapDbRow[]>`SELECT ${COLS(sql)} FROM site_basemap WHERE id = ${id}`
  return row ?? null
}

export async function findForUpdate(tx: Tx, id: string): Promise<BasemapDbRow | null> {
  const [row] = await tx<BasemapDbRow[]>`SELECT ${COLS(tx)} FROM site_basemap WHERE id = ${id} FOR UPDATE`
  return row ?? null
}

export async function list(): Promise<BasemapDbRow[]> {
  const sql = db()
  return sql<BasemapDbRow[]>`SELECT ${COLS(sql)} FROM site_basemap ORDER BY created_at DESC, id DESC`
}

export async function active(): Promise<BasemapDbRow | null> {
  const sql = db()
  const [row] = await sql<BasemapDbRow[]>`SELECT ${COLS(sql)} FROM site_basemap WHERE is_active`
  return row ?? null
}

export async function markQueued(tx: Tx, id: string): Promise<void> {
  await tx`UPDATE site_basemap SET status = 'queued', updated_at = now() WHERE id = ${id}`
}

/** Satu aktif global: matikan yang lain dulu (partial unique index), lalu aktifkan. */
export async function setActive(tx: Tx, id: string): Promise<void> {
  await tx`UPDATE site_basemap SET is_active = false, updated_at = now() WHERE is_active AND id <> ${id}`
  await tx`UPDATE site_basemap SET is_active = true, updated_at = now() WHERE id = ${id}`
}

export async function clearActive(tx: Tx, id: string): Promise<void> {
  await tx`UPDATE site_basemap SET is_active = false, updated_at = now() WHERE id = ${id}`
}

export async function remove(tx: Tx, id: string): Promise<void> {
  await tx`DELETE FROM site_basemap WHERE id = ${id}`
}

/** File tile hilang: `failed` + `MISSING_FILE`, sekaligus dinonaktifkan (CHECK aktif hanya kalau ready). */
export async function markMissing(ids: string[]): Promise<void> {
  await db()`
    UPDATE site_basemap SET status = 'failed', error_code = 'MISSING_FILE', is_active = false, updated_at = now()
    WHERE id = ANY(${ids}) AND status = 'ready'`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'site_basemap', ${id}, ${tx.json(data as never)})`
}

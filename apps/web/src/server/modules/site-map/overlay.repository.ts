import 'server-only'
import type { OverlayFeatureCollection } from '@fms/shared'
import { db, type Tx } from '../../db'

/** Baris daftar overlay (tanpa fitur: bisa besar); `bounds` = [barat, selatan, timur, utara]. */
export type OverlayRow = {
  id: string
  name: string
  sourceName: string
  epsg: number
  lineCount: number
  pointCount: number
  elevMin: number | null
  elevMax: number | null
  bounds: [number, number, number, number]
  isVisible: boolean
  createdBy: string
  createdAt: Date
}

// elev_min/max bertipe real: dibulatkan supaya 275.1 tidak kembali sebagai 275.1000061
const COLS = (sql: Tx | ReturnType<typeof db>) => sql`
  id, name, source_name, epsg, line_count, point_count,
  round(elev_min::numeric, 3)::float8 AS elev_min, round(elev_max::numeric, 3)::float8 AS elev_max,
  jsonb_build_array(ST_XMin(bounds), ST_YMin(bounds), ST_XMax(bounds), ST_YMax(bounds)) AS bounds,
  is_visible, created_by, created_at`

/** Koordinat gambar CAD (`epsg`) ke WGS84 untuk semua titik sekaligus, urutan dijaga, dibulatkan 7 desimal. */
export async function toWgs84Many(points: [number, number][], epsg: number): Promise<[number, number][]> {
  const rows = await db()<{ lon: number; lat: number }[]>`
    SELECT round(ST_X(g)::numeric, 7)::float8 AS lon, round(ST_Y(g)::numeric, 7)::float8 AS lat
    FROM unnest(${points.map((p) => p[0])}::float8[], ${points.map((p) => p[1])}::float8[]) WITH ORDINALITY AS t(x, y, n),
         LATERAL ST_Transform(ST_SetSRID(ST_MakePoint(t.x, t.y), ${epsg}::int), 4326) AS g
    ORDER BY t.n`
  return rows.map((r) => [r.lon, r.lat])
}

export async function insert(
  tx: Tx,
  r: {
    name: string
    sourceName: string
    epsg: number
    data: OverlayFeatureCollection['data']
    lineCount: number
    pointCount: number
    elevMin: number | null
    elevMax: number | null
    bounds: [number, number, number, number]
    actor: string
  },
): Promise<OverlayRow> {
  const [w, s, e, n] = r.bounds
  const [row] = await tx<OverlayRow[]>`
    INSERT INTO site_overlay (id, name, source_name, epsg, features, line_count, point_count, elev_min, elev_max,
                              bounds, created_by)
    VALUES ('OV-' || lpad(nextval('site_overlay_seq')::text, 4, '0'), ${r.name}, ${r.sourceName}, ${r.epsg},
            ${tx.json(r.data as never)}, ${r.lineCount}, ${r.pointCount}, ${r.elevMin}, ${r.elevMax},
            ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326), ${r.actor})
    RETURNING ${COLS(tx)}`
  if (!row) throw new Error('insert site_overlay tanpa hasil')
  return row
}

export async function list(): Promise<OverlayRow[]> {
  const sql = db()
  return sql<OverlayRow[]>`SELECT ${COLS(sql)} FROM site_overlay ORDER BY created_at DESC, id DESC`
}

export async function findForUpdate(tx: Tx, id: string): Promise<OverlayRow | null> {
  const [row] = await tx<OverlayRow[]>`SELECT ${COLS(tx)} FROM site_overlay WHERE id = ${id} FOR UPDATE`
  return row ?? null
}

export async function setVisible(tx: Tx, id: string, isVisible: boolean): Promise<void> {
  await tx`UPDATE site_overlay SET is_visible = ${isVisible} WHERE id = ${id}`
}

export async function remove(tx: Tx, id: string): Promise<void> {
  await tx`DELETE FROM site_overlay WHERE id = ${id}`
}

/** Overlay yang ditampilkan di peta, urutan unggah. */
export async function visible(): Promise<OverlayFeatureCollection[]> {
  return db()<OverlayFeatureCollection[]>`
    SELECT id, name, features AS data FROM site_overlay WHERE is_visible ORDER BY created_at, id`
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'site_overlay', ${id}, ${tx.json(data as never)})`
}

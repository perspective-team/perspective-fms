/** SQL alert (dipakai worker & web). */
import type { AlertLite, AlertSeverity, AlertType } from '@fms/shared'
import type { Db } from '../client'

export type NewAlert = {
  type: AlertType
  severity: AlertSeverity
  unitId: string | null
  refTable?: string | null
  refId?: number | null
  title: string
  message?: string | null
  locationLabel?: string | null
  lon?: number | null
  lat?: number | null
  targetRoles: string[]
  createdAt: Date
  payload?: Record<string, unknown>
  actor?: string
}

type AlertRow = {
  id: number
  type: AlertType
  severity: AlertSeverity
  unitId: string | null
  title: string
  message: string | null
  locationLabel: string | null
  status: AlertLite['status']
  createdAt: Date
  targetRoles: string[]
  lon: number | null
  lat: number | null
}

export function toAlertLite(r: AlertRow): AlertLite {
  return {
    id: r.id,
    type: r.type,
    severity: r.severity,
    unitId: r.unitId,
    title: r.title,
    message: r.message,
    locationLabel: r.locationLabel,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    targetRoles: r.targetRoles,
    lat: r.lat,
    lon: r.lon,
  }
}

export const ALERT_COLUMNS = `id, type, severity, unit_id, title, message, location_label, status, created_at, target_roles,
  ST_X(geom) AS lon, ST_Y(geom) AS lat`

export async function insertAlert(sql: Db, a: NewAlert): Promise<AlertLite> {
  const geom =
    a.lon != null && a.lat != null ? sql`ST_SetSRID(ST_MakePoint(${a.lon}, ${a.lat}), 4326)` : sql`NULL`
  const [row] = await sql<AlertRow[]>`
    INSERT INTO alert (type, severity, unit_id, ref_table, ref_id, title, message, location_label, geom,
                       target_roles, created_at, payload)
    VALUES (${a.type}, ${a.severity}, ${a.unitId}, ${a.refTable ?? null}, ${a.refId ?? null}, ${a.title},
            ${a.message ?? null}, ${a.locationLabel ?? null}, ${geom}, ${a.targetRoles}::text[], ${a.createdAt},
            ${sql.json((a.payload ?? {}) as never)})
    RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
  if (!row) throw new Error('Gagal menyimpan alert')
  await sql`INSERT INTO alert_activity (alert_id, ts, actor, action) VALUES (${row.id}, ${a.createdAt}, ${a.actor ?? 'system'}, 'created')`
  return toAlertLite(row)
}

/**
 * Alert turunan telemetri tanpa tabel event sendiri (fatigue, keluar area buang bermuatan): replay batch setelah
 * crash (#5) tidak menggandakan, kuncinya tipe + unit + waktu. null = sudah ada. Aman karena antrian writer berurutan.
 */
export async function insertAlertOnce(sql: Db, a: NewAlert): Promise<AlertLite | null> {
  const [dup] = await sql`
    SELECT 1 FROM alert WHERE type = ${a.type} AND unit_id = ${a.unitId} AND created_at = ${a.createdAt} LIMIT 1`
  return dup ? null : insertAlert(sql, a)
}

/** Tutup alert terbuka berdasarkan referensi (mis. breakdown selesai). */
export async function resolveAlertsByRef(
  sql: Db,
  refTable: string,
  refId: number,
  at: Date,
  actor: string,
): Promise<AlertLite[]> {
  const rows = await sql<AlertRow[]>`
    UPDATE alert SET status = 'resolved', resolved_at = ${at},
           resolved_by = (SELECT id FROM app_user WHERE id = ${actor})
    WHERE ref_table = ${refTable} AND ref_id = ${refId} AND status IN ('open', 'acknowledged', 'in_progress')
    RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
  for (const r of rows) {
    await sql`INSERT INTO alert_activity (alert_id, ts, actor, action) VALUES (${r.id}, ${at}, ${actor}, 'resolved')`
  }
  return rows.map(toAlertLite)
}

/** Tutup alert terbuka tipe tertentu untuk unit (mis. offline pulih). */
export async function resolveOpenAlerts(
  sql: Db,
  unitId: string,
  type: AlertType,
  at: Date,
  note: string,
): Promise<AlertLite[]> {
  const rows = await sql<AlertRow[]>`
    UPDATE alert SET status = 'resolved', resolved_at = ${at}
    WHERE unit_id = ${unitId} AND type = ${type} AND status IN ('open', 'acknowledged', 'in_progress')
    RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
  for (const r of rows) {
    await sql`INSERT INTO alert_activity (alert_id, ts, actor, action, note) VALUES (${r.id}, ${at}, 'system', 'resolved', ${note})`
  }
  return rows.map(toAlertLite)
}

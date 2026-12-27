import 'server-only'
import { ALERT_COLUMNS, toAlertLite } from '@fms/db'
import { seesAllAlerts } from '@fms/domain'
import type { AlertLite, BuiltinRole } from '@fms/shared'
import { db } from '../../db'
import type { ListAlertsQuery } from './alerts.schema'

type Row = Parameters<typeof toAlertLite>[0]

export type AlertDetail = AlertLite & {
  refTable: string | null
  refId: number | null
  payload: Record<string, unknown>
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  resolvedAt: string | null
  resolvedBy: string | null
  activity: { id: number; ts: string; actor: string | null; action: string; note: string | null }[]
}

export async function listAlerts(
  q: ListAlertsQuery,
  baseRole: BuiltinRole,
  win: { from: Date; to: Date },
): Promise<AlertLite[]> {
  const sql = db()
  // filter Terbuka: alert yang belum selesai selalu tampil, berapa lama pun umurnya (tidak ikut periode)
  const onlyOpen =
    q.status.length > 0 && q.status.every((s) => s === 'open' || s === 'acknowledged' || s === 'in_progress')
  const rows = await sql<Row[]>`
    SELECT ${sql.unsafe(ALERT_COLUMNS)} FROM alert
    WHERE ${onlyOpen ? sql`true` : sql`created_at >= ${win.from} AND created_at <= ${win.to}`}
      ${seesAllAlerts(baseRole) ? sql`` : sql`AND ${baseRole} = ANY(target_roles)`}
      ${q.status.length ? sql`AND status = ANY(${q.status}::text[])` : sql``}
      ${q.type.length ? sql`AND type = ANY(${q.type}::text[])` : sql``}
      ${q.severity.length ? sql`AND severity = ANY(${q.severity}::text[])` : sql``}
      ${q.unit ? sql`AND unit_id = ${q.unit}` : sql``}
    ORDER BY created_at DESC
    LIMIT ${q.limit}`
  return rows.map(toAlertLite)
}

/** Alert terbuka untuk Sites overview: yang dibuat sesudah `freshFrom` dulu, lalu kritis, lalu yang terbaru. Tanpa tingkat info. */
export async function topOpen(baseRole: BuiltinRole, freshFrom: Date, limit: number): Promise<AlertLite[]> {
  const sql = db()
  const rows = await sql<Row[]>`
    SELECT ${sql.unsafe(ALERT_COLUMNS)} FROM alert
    WHERE status IN ('open', 'acknowledged', 'in_progress') AND severity IN ('critical', 'warning')
      ${seesAllAlerts(baseRole) ? sql`` : sql`AND ${baseRole} = ANY(target_roles)`}
    ORDER BY created_at >= ${freshFrom} DESC, severity = 'critical' DESC, created_at DESC
    LIMIT ${limit}`
  return rows.map(toAlertLite)
}

export async function countOpen(baseRole: BuiltinRole): Promise<number> {
  const sql = db()
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM alert WHERE status IN ('open', 'acknowledged', 'in_progress')
      ${seesAllAlerts(baseRole) ? sql`` : sql`AND ${baseRole} = ANY(target_roles)`}`
  return r?.n ?? 0
}

export async function getAlert(id: number): Promise<AlertDetail | null> {
  const sql = db()
  const [row] = await sql<
    (Row & {
      refTable: string | null
      refId: number | null
      payload: Record<string, unknown>
      acknowledgedAt: Date | null
      acknowledgedBy: string | null
      resolvedAt: Date | null
      resolvedBy: string | null
    })[]
  >`SELECT ${sql.unsafe(ALERT_COLUMNS)}, ref_table, ref_id, payload, acknowledged_at, acknowledged_by, resolved_at, resolved_by
    FROM alert WHERE id = ${id}`
  if (!row) return null
  const activity = await sql<
    { id: number; ts: Date; actor: string | null; action: string; note: string | null }[]
  >`
    SELECT id, ts, actor, action, note FROM alert_activity WHERE alert_id = ${id} ORDER BY ts, id`
  return {
    ...toAlertLite(row),
    refTable: row.refTable,
    refId: row.refId,
    payload: row.payload,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    acknowledgedBy: row.acknowledgedBy,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: row.resolvedBy,
    activity: activity.map((a) => ({ ...a, ts: a.ts.toISOString() })),
  }
}

/** Ubah status alert + catat aktivitas dalam satu transaksi. */
export async function updateAlertStatus(
  id: number,
  next: 'acknowledged' | 'in_progress' | 'resolved' | 'dismissed' | null,
  action: string,
  actor: string,
  at: Date,
  note: string | null,
): Promise<AlertLite | null> {
  return db().begin(async (tx) => {
    const sql = tx as unknown as ReturnType<typeof db>
    // cuma alert yang masih terbuka yang boleh maju: assign/ack telat tidak membuka lagi alert yang sudah selesai,
    // resolve ulang tidak menimpa resolved_by. null = alert tidak ada atau sudah selesai.
    const OPEN_STATUSES = sql(['open', 'acknowledged', 'in_progress'])
    let row: Row | undefined
    if (next === 'acknowledged') {
      ;[row] = await sql<Row[]>`
        UPDATE alert SET status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END,
               acknowledged_at = coalesce(acknowledged_at, ${at}), acknowledged_by = coalesce(acknowledged_by, ${actor})
        WHERE id = ${id} AND status IN ${OPEN_STATUSES} RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
    } else if (next === 'in_progress') {
      ;[row] = await sql<Row[]>`
        UPDATE alert SET status = 'in_progress', acknowledged_at = coalesce(acknowledged_at, ${at}),
               acknowledged_by = coalesce(acknowledged_by, ${actor})
        WHERE id = ${id} AND status IN ${OPEN_STATUSES} RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
    } else if (next === 'resolved' || next === 'dismissed') {
      ;[row] = await sql<Row[]>`
        UPDATE alert SET status = ${next}, resolved_at = ${at}, resolved_by = ${actor},
               acknowledged_at = coalesce(acknowledged_at, ${at}), acknowledged_by = coalesce(acknowledged_by, ${actor})
        WHERE id = ${id} AND status IN ${OPEN_STATUSES} RETURNING ${sql.unsafe(ALERT_COLUMNS)}`
    } else {
      ;[row] = await sql<Row[]>`SELECT ${sql.unsafe(ALERT_COLUMNS)} FROM alert WHERE id = ${id}`
    }
    if (!row) return null
    await sql`INSERT INTO alert_activity (alert_id, ts, actor, action, note) VALUES (${id}, ${at}, ${actor}, ${action}, ${note})`
    return toAlertLite(row)
  })
}

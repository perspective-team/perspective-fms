import 'server-only'
import type { UnitStatus } from '@fms/shared'
import { db } from '../../db'

export type StateIsland = {
  status: UnitStatus
  reasonCode: string | null
  reasonName: string | null
  operatorName: string | null
  startedAt: Date
  endedAt: Date
}

/**
 * Log status unit dalam jendela [from, to), dipotong ke jendela, baris berurutan yang sama status + alasan
 * dan bersambung digabung jadi satu rentang (gaps-and-islands). Operator = yang tercatat di awal rentang.
 */
export async function stateIslands(unitId: string, from: Date, to: Date): Promise<StateIsland[]> {
  return db()<StateIsland[]>`
    WITH s AS (
      SELECT status, reason_code, operator_id,
             greatest(started_at, ${from}) AS a, least(coalesce(ended_at, ${to}), ${to}) AS b
      FROM unit_state_log
      WHERE unit_id = ${unitId} AND started_at < ${to} AND coalesce(ended_at, ${to}) > ${from}
    ), f AS (
      SELECT *, CASE WHEN lag(status) OVER w = status
                      AND lag(reason_code) OVER w IS NOT DISTINCT FROM reason_code
                      AND lag(b) OVER w >= a - interval '1 second' THEN 0 ELSE 1 END AS brk
      FROM s WINDOW w AS (ORDER BY a)
    ), g AS (
      SELECT *, sum(brk) OVER (ORDER BY a ROWS UNBOUNDED PRECEDING) AS grp FROM f
    ), i AS (
      SELECT status, reason_code, min(a) AS started_at, max(b) AS ended_at,
             (array_agg(operator_id ORDER BY a))[1] AS operator_id
      FROM g GROUP BY grp, status, reason_code
    )
    SELECT i.status, i.reason_code, d.name AS reason_name, o.full_name AS operator_name, i.started_at, i.ended_at
    FROM i
    LEFT JOIN delay_code d ON d.code = i.reason_code
    LEFT JOIN operator o ON o.id = i.operator_id
    WHERE i.ended_at > i.started_at
    ORDER BY i.started_at`
}

/** Total detik per status dalam jendela (angka persis, bukan dari timeline yang diratakan). */
export async function stateTotals(unitId: string, from: Date, to: Date) {
  return db()<{ status: UnitStatus; seconds: number; times: number }[]>`
    SELECT status, count(*) FILTER (WHERE coalesce(ended_at, ${to}) > started_at)::int AS times,
           sum(extract(epoch FROM least(coalesce(ended_at, ${to}), ${to}) - greatest(started_at, ${from})))::float8 AS seconds
    FROM unit_state_log
    WHERE unit_id = ${unitId} AND started_at < ${to} AND coalesce(ended_at, ${to}) > ${from}
    GROUP BY status
    ORDER BY seconds DESC`
}

export type BreakdownHistoryRow = {
  id: number
  categoryCode: string
  categoryName: string
  description: string | null
  status: string
  source: string
  locationLabel: string | null
  assignedTo: string | null
  operatorName: string | null
  reportedAt: Date
  resolvedAt: Date | null
  hmAtReport: number | null
  hmAtResolve: number | null
  engineSeconds: number | null
}

/** Breakdown unit yang terbuka di jendela (termasuk yang dilaporkan sebelumnya tapi belum selesai). */
export async function breakdownHistory(unitId: string, from: Date, to: Date, limit = 100) {
  return db()<BreakdownHistoryRow[]>`
    SELECT b.id, b.category_code, c.name AS category_name, b.description, b.status, b.source,
           b.location_label, b.assigned_to, o.full_name AS operator_name, b.reported_at, b.resolved_at,
           b.hm_at_report, b.hm_at_resolve, b.engine_seconds
    FROM breakdown b
    JOIN breakdown_category c ON c.code = b.category_code
    LEFT JOIN operator o ON o.id = b.operator_id
    WHERE b.unit_id = ${unitId} AND b.reported_at < ${to} AND coalesce(b.resolved_at, 'infinity') > ${from}
    ORDER BY b.reported_at DESC
    LIMIT ${limit}`
}

/** Ritase valid per hari kalender site. */
export async function ritasePerDay(unitId: string, from: Date, to: Date, tz: string) {
  return db()<{ day: string; ritase: number }[]>`
    SELECT (dump_end_at AT TIME ZONE ${tz})::date AS day, count(*)::int AS ritase
    FROM cycle
    WHERE unit_id = ${unitId} AND dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
    GROUP BY 1 ORDER BY 1`
}

/** Operator yang login di unit ini dalam jendela, lama login dipotong ke jendela. */
export async function operatorsInWindow(unitId: string, from: Date, to: Date) {
  return db()<{ id: string; name: string; sessions: number; seconds: number; lastLoginAt: Date }[]>`
    SELECT o.id, o.full_name AS name, count(*)::int AS sessions,
           sum(extract(epoch FROM least(coalesce(s.logout_at, ${to}), ${to}) - greatest(s.login_at, ${from})))::float8 AS seconds,
           max(s.login_at) AS last_login_at
    FROM operator_session s
    JOIN operator o ON o.id = s.operator_id
    WHERE s.unit_id = ${unitId} AND s.login_at < ${to} AND coalesce(s.logout_at, ${to}) > ${from}
    GROUP BY o.id, o.full_name
    ORDER BY seconds DESC`
}

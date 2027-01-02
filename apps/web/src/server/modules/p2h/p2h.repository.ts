import 'server-only'
import type { P2hDetail, P2hDoc, P2hRow } from '@/lib/p2h-approval'
import { db } from '../../db'

const HAS_FINDING = '$.items[*] ? (@.ok == false)'

const cols = (sql: ReturnType<typeof db>) => sql`
  a.id, CASE WHEN a.status = 'pending' AND s.logout_at IS NOT NULL THEN 'cancelled' ELSE a.status END AS status,
  s.unit_id, a.operator_name, s.shift_date::text AS shift_date, s.shift_code, a.submitted_at,
  jsonb_array_length(jsonb_path_query_array(a.form, ${HAS_FINDING}::jsonpath)) AS findings,
  cardinality(f.risks) AS fit_risks, a.decided_by_name, a.decided_at, a.reject_reason`

/** `date` kosong: yang menunggu keputusan (sesi operatornya masih terbuka), paling lama dulu. */
export async function list(date?: string): Promise<P2hRow[]> {
  const sql = db()
  return sql<P2hRow[]>`
    SELECT ${cols(sql)}
    FROM p2h_submission a JOIN operator_session s ON s.id = a.session_id LEFT JOIN fit_check f ON f.session_id = s.id
    WHERE ${date ? sql`s.shift_date = ${date}` : sql`a.status = 'pending' AND s.logout_at IS NULL`}
    ORDER BY a.submitted_at, a.id`
}

export async function find(id: number): Promise<P2hDetail | null> {
  const sql = db()
  const [r] = await sql<P2hDetail[]>`
    SELECT ${cols(sql)}, a.form, f.risks
    FROM p2h_submission a JOIN operator_session s ON s.id = a.session_id LEFT JOIN fit_check f ON f.session_id = s.id
    WHERE a.id = ${id}`
  return r ?? null
}

export async function tokenOf(id: number): Promise<string | null> {
  const [r] = await db()<{ token: string | null }[]>`SELECT token FROM p2h_submission WHERE id = ${id}`
  return r?.token ?? null
}

/** Token P2H yang disetujui di sesi tablet ini. */
export async function sessionToken(sessionId: number): Promise<string | null> {
  const [r] = await db()<{ token: string }[]>`
    SELECT token FROM p2h_submission WHERE session_id = ${sessionId} AND status = 'approved' ORDER BY id DESC LIMIT 1`
  return r?.token ?? null
}

export async function findDoc(token: string): Promise<P2hDoc | null> {
  const [r] = await db()<P2hDoc[]>`
    SELECT s.unit_id, a.operator_name, s.shift_date::text AS shift_date, s.shift_code, a.submitted_at,
           a.decided_by_name AS approved_by_name, a.decided_at AS approved_at, s.logout_at IS NULL AS session_open, a.form
    FROM p2h_submission a JOIN operator_session s ON s.id = a.session_id
    WHERE a.token = ${token}`
  return r ?? null
}

type Actor = { id: string; name: string }

/**
 * Setujui yang masih menunggu, form bugarnya terisi, dan sesinya terbuka; sisanya dilewati. `cleanOnly`: yang punya
 * temuan atau jawaban bugar berisiko juga dilewati. Mengembalikan unit yang disetujui.
 */
export async function approve(p: {
  ids: number[]
  tokens: string[]
  by: Actor
  at: Date
  cleanOnly: boolean
}): Promise<{ id: number; unitId: string; loginAt: Date }[]> {
  const sql = db()
  return sql<{ id: number; unitId: string; loginAt: Date }[]>`
    WITH d AS (
      UPDATE p2h_submission a
      SET status = 'approved', token = t.token, decided_by = ${p.by.id}, decided_by_name = ${p.by.name}, decided_at = ${p.at}
      FROM unnest(${p.ids}::bigint[], ${p.tokens}::text[]) AS t(id, token), operator_session s, fit_check f
      WHERE a.id = t.id AND a.status = 'pending' AND s.id = a.session_id AND s.logout_at IS NULL AND f.session_id = s.id
        ${p.cleanOnly ? sql`AND cardinality(f.risks) = 0 AND NOT jsonb_path_exists(a.form, ${HAS_FINDING}::jsonpath)` : sql``}
      RETURNING a.id, s.unit_id, s.login_at, a.operator_name
    ), log AS (
      INSERT INTO audit_log (actor, action, entity, entity_id, data)
      SELECT ${p.by.id}, 'p2h_approve', 'unit', d.unit_id, jsonb_build_object('p2hId', d.id, 'operator', d.operator_name) FROM d
    )
    SELECT id, unit_id, login_at FROM d`
}

/**
 * Tolak: P2H sesi itu dikosongkan supaya operator mengisi ulang. HM awal yang ditolak sempat jadi HM akhir operator
 * sebelumnya (`fillMissingHmEnd`), jadi ditarik lagi: kalau salah ketik, angka itu akan menolak HM yang benar.
 */
export async function reject(p: {
  id: number
  by: Actor
  at: Date
  reason: string
}): Promise<{ unitId: string } | null> {
  const [r] = await db()<{ unitId: string }[]>`
    WITH d AS (
      UPDATE p2h_submission a
      SET status = 'rejected', reject_reason = ${p.reason}, decided_by = ${p.by.id}, decided_by_name = ${p.by.name},
          decided_at = ${p.at}
      FROM operator_session s, fit_check f
      WHERE a.id = ${p.id} AND a.status = 'pending' AND s.id = a.session_id AND s.logout_at IS NULL AND f.session_id = s.id
      RETURNING a.id, a.session_id, a.operator_name
    ), s AS (
      UPDATE operator_session s SET p2h = NULL FROM d WHERE s.id = d.session_id RETURNING s.id, s.unit_id, s.hm_login
    ), prev AS (
      SELECT o.id FROM operator_session o JOIN s ON o.unit_id = s.unit_id AND o.id <> s.id
      WHERE o.source = 'tablet' AND o.logout_at IS NOT NULL ORDER BY o.login_at DESC, o.id DESC LIMIT 1
    ), undo AS (
      UPDATE operator_session o
      SET hm_logout = NULL, hm_logout_source = NULL, summary = jsonb_set(o.summary, '{hmEnd}', 'null')
      FROM prev, s
      WHERE o.id = prev.id AND o.hm_logout_source = 'next_operator' AND o.hm_logout = s.hm_login
        AND NOT EXISTS (SELECT 1 FROM shift_close c WHERE c.shift_date = o.shift_date AND c.shift_code = o.shift_code)
    ), log AS (
      INSERT INTO audit_log (actor, action, entity, entity_id, data)
      SELECT ${p.by.id}, 'p2h_reject', 'unit', s.unit_id,
             jsonb_build_object('p2hId', d.id, 'operator', d.operator_name, 'reason', ${p.reason}::text) FROM d, s
    )
    SELECT unit_id FROM s`
  return r ?? null
}

import 'server-only'
import type { Crew } from '@fms/domain'
import type { SessionEndReason, SessionSource, SessionSummary, ShiftCode } from '@fms/shared'
import { db } from '../../db'
import type { RawP2hShift } from '../reports/p2h-report'
import type { RawAttendance, RawP2h, RawSession } from './attendance.rows'

type JsonSession = {
  id: number
  unitId: string
  source: SessionSource
  loginAt: string
  logoutAt: string | null
  endReason: SessionEndReason | null
  hmLogin: number | null
  hmLogout: number | null
  hmLogoutSource: 'operator' | 'next_operator' | 'system' | 'dispatcher' | null
  p2h: RawP2h
  summary: SessionSummary | null
  next: RawSession['next']
  fitRisks: string[] | null
}

type Row = Omit<RawAttendance, 'sessions'> & { sessions: JsonSession[] }

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** Operator terjadwal: roster unit aktif bertablet, operator aktif (dipakai Kehadiran dan laporan P2H). */
const activeRoster = (sql: ReturnType<typeof db>) => sql`
  SELECT r.operator_id, r.unit_id, r.crew
  FROM unit_roster r
  JOIN unit u ON u.id = r.unit_id
  JOIN operator o ON o.id = r.operator_id
  WHERE u.is_active AND u.devices->>'tablet' IS NOT NULL AND o.is_active`

/**
 * Satu query: operator terjadwal (roster crew shift ini di unit aktif bertablet, operator aktif) digabung
 * dengan semua sesi shift itu. `next` = sesi yang mulai tepat saat sesi `replaced` ini ditutup, di unit yang sama
 * (didahulukan) atau milik operator yang sama (operator pindah unit).
 */
export async function attendanceRaw(p: {
  shiftDate: string
  shiftCode: ShiftCode
  crew: Crew
  operatorId?: string
}): Promise<RawAttendance[]> {
  const sql = db()
  const onlyOp = p.operatorId !== undefined ? sql`AND o.id = ${p.operatorId}` : sql``
  const rows = await sql<Row[]>`
    WITH roster AS (
      SELECT operator_id, unit_id FROM (${activeRoster(sql)}) ar WHERE ar.crew = ${p.crew}
    ),
    sess AS (
      SELECT s.operator_id,
             jsonb_agg(jsonb_build_object(
               'id', s.id, 'unitId', s.unit_id, 'source', s.source, 'loginAt', s.login_at,
               'logoutAt', s.logout_at, 'endReason', s.end_reason, 'hmLogin', s.hm_login,
               'hmLogout', s.hm_logout, 'hmLogoutSource', s.hm_logout_source, 'p2h', s.p2h,
               'summary', s.summary, 'next', nx.next, 'fitRisks', fc.risks
             ) ORDER BY s.login_at, s.id) AS sessions
      FROM operator_session s
      LEFT JOIN fit_check fc ON fc.session_id = s.id
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('operatorId', n.operator_id, 'name', o2.full_name, 'unitId', n.unit_id) AS next
        FROM operator_session n
        JOIN operator o2 ON o2.id = n.operator_id
        WHERE s.end_reason = 'replaced' AND n.id <> s.id AND n.login_at = s.logout_at
          AND (n.unit_id = s.unit_id OR n.operator_id = s.operator_id)
        ORDER BY (n.unit_id = s.unit_id) DESC, n.id
        LIMIT 1
      ) nx ON true
      WHERE s.shift_date = ${p.shiftDate} AND s.shift_code = ${p.shiftCode}
      GROUP BY s.operator_id
    )
    SELECT o.id AS operator_id, o.full_name AS name, o.employee_no, o.crew, o.role,
           ro.unit_id AS scheduled_unit_id, coalesce(se.sessions, '[]'::jsonb) AS sessions
    FROM operator o
    LEFT JOIN roster ro ON ro.operator_id = o.id
    LEFT JOIN sess se ON se.operator_id = o.id
    WHERE (ro.operator_id IS NOT NULL OR se.operator_id IS NOT NULL) ${onlyOp}`
  return rows.map((r) => ({
    ...r,
    sessions: r.sessions.map((s) => ({
      ...s,
      loginAt: new Date(s.loginAt),
      logoutAt: s.logoutAt ? new Date(s.logoutAt) : null,
      hmLogin: num(s.hmLogin),
      hmLogout: num(s.hmLogout),
    })),
  }))
}

/**
 * Laporan P2H & kesiapan kerja: satu baris per operator per shift di daftar shift. Operator = terjadwal (roster
 * crew shift itu) atau punya sesi. P2H dan form bugar dari sesi terakhir operator di shift itu, sama dengan Kehadiran.
 */
export async function p2hByShifts(
  shifts: readonly { shiftDate: string; shiftCode: ShiftCode; crew: Crew }[],
): Promise<RawP2hShift[]> {
  if (shifts.length === 0) return []
  const sql = db()
  return sql<RawP2hShift[]>`
    WITH sh AS (
      SELECT * FROM unnest(${shifts.map((s) => s.shiftDate)}::date[], ${shifts.map((s) => s.shiftCode)}::text[],
                           ${shifts.map((s) => s.crew)}::text[]) AS x(shift_date, shift_code, crew)
    ),
    sched AS (
      SELECT sh.shift_date, sh.shift_code, ar.operator_id, ar.unit_id
      FROM sh JOIN (${activeRoster(sql)}) ar ON ar.crew = sh.crew
    ),
    last AS (
      SELECT DISTINCT ON (s.shift_date, s.shift_code, s.operator_id)
             s.id AS session_id, s.shift_date, s.shift_code, s.operator_id, s.unit_id, s.login_at, s.p2h,
             fc.risks AS fit_risks, fc.submitted_at AS fit_at
      FROM operator_session s
      JOIN sh ON sh.shift_date = s.shift_date AND sh.shift_code = s.shift_code
      LEFT JOIN fit_check fc ON fc.session_id = s.id
      ORDER BY s.shift_date, s.shift_code, s.operator_id, s.login_at DESC, s.id DESC
    )
    SELECT coalesce(l.shift_date, sc.shift_date)::text AS shift_date,
           coalesce(l.shift_code, sc.shift_code) AS shift_code,
           o.id AS operator_id, o.full_name AS name, o.employee_no, o.crew,
           coalesce(l.unit_id, sc.unit_id) AS unit_id, l.login_at, l.p2h, l.fit_risks, l.fit_at, l.session_id
    FROM sched sc
    FULL JOIN last l
      ON l.shift_date = sc.shift_date AND l.shift_code = sc.shift_code AND l.operator_id = sc.operator_id
    JOIN operator o ON o.id = coalesce(l.operator_id, sc.operator_id)
    ORDER BY 1, 2, 7, 4`
}

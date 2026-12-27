import 'server-only'
import type { ActivityItem, ActivityKind, ActivitySummary, ActivityUser } from '@/lib/activity'
import { core } from '../../core-db'
import { db } from '../../db'

type Range = { from: Date; to: Date }
export type ActivityFilterSql = { kinds: readonly ActivityKind[]; user?: string; q?: string; limit: number }

/** Baris `core.audit_log`; nama key = kolom `jsonb_to_recordset` di `events()`. */
type CoreEvent = {
  id: number
  ts: Date
  actor: string | null
  action: string
  entity: string | null
  entity_id: string | null
  data: Record<string, unknown>
}

type AccountName = { id: string; name: string }

/** Nama semua akun: `app_user` site cuma memuat akun yang punya akses ke site ini. */
export async function listAccountNames(): Promise<AccountName[]> {
  return core()<AccountName[]>`SELECT id, full_name AS name FROM core.account`
}

const accountsTable = (sql: ReturnType<typeof db>, accounts: AccountName[]) =>
  sql`jsonb_to_recordset(${sql.json(accounts)}) AS n(id text, name text)`

/** Login, akun, dan role: baris untuk semua site (`site_id` NULL) atau site ini, tidak pernah site lain. */
export async function listCoreEvents(r: Range, siteId: string): Promise<CoreEvent[]> {
  const sql = core()
  // shortcut: maks 20.000 login gagal dan 20.000 baris lain, yang terbaru. Filter dan cari jalan sesudah batas ini, jadi
  // di atasnya hasil, total, dan ringkasan kurang; saring dan hitung di core kalau tercapai.
  // Dua batas terpisah: login gagal bisa dibanjiri siapa saja, jangan sampai menggeser baris lain.
  const newest = (action: ReturnType<typeof sql>) => sql`
    (SELECT id, ts, actor, action, entity, entity_id, data FROM core.audit_log
     WHERE ts >= ${r.from} AND ts < ${r.to} AND (site_id IS NULL OR site_id = ${siteId}) AND ${action}
     ORDER BY ts DESC, id DESC
     LIMIT 20000)`
  const rows = await sql<(Omit<CoreEvent, 'entity_id'> & { entityId: string | null })[]>`
    ${newest(sql`action = 'login_failed'`)} UNION ALL ${newest(sql`action <> 'login_failed'`)}`
  return rows.map(({ entityId, ...x }) => ({ ...x, entity_id: entityId }))
}

/**
 * Satu linimasa dari `audit_log` site (perubahan data, login lama hasil impor), `core.audit_log` (login, logout,
 * login gagal, akun, role; dikirim sebagai JSON karena akun site tidak boleh membacanya), dan `operator_session`
 * (operator masuk/keluar unit di tablet). Waktu tablet ditulis jam simulator; di kecepatan 1x sama dengan jam asli.
 */
function events(sql: ReturnType<typeof db>, r: Range, coreEvents: CoreEvent[], accounts: AccountName[]) {
  return sql`
    SELECT a.id, a.ts AS at,
           CASE WHEN a.action IN ('login', 'logout', 'login_failed') THEN a.action ELSE 'change' END AS kind,
           a.actor AS actor_id, n.name AS actor_name, u.role AS actor_role,
           a.action, a.entity, a.entity_id, a.data->>'ip' AS ip, a.data->>'ua' AS ua, a.data
    FROM (
      SELECT 'a' || id AS id, ts, actor, action, entity, entity_id, data FROM audit_log
      WHERE ts >= ${r.from} AND ts < ${r.to}
      UNION ALL
      SELECT 'c' || id, ts, actor, action, entity, entity_id, data
      FROM jsonb_to_recordset(${sql.json(coreEvents as never)}) AS x(id bigint, ts timestamptz, actor text,
           action text, entity text, entity_id text, data jsonb)
    ) a LEFT JOIN app_user u ON u.id = a.actor
    LEFT JOIN ${accountsTable(sql, accounts)} ON n.id = a.actor
    UNION ALL
    SELECT 's' || s.id || 'i', s.login_at, 'tablet_in', s.operator_id, o.full_name, 'operator',
           'tablet_login', 'unit', s.unit_id, NULL, NULL,
           jsonb_build_object('shift', s.shift_code, 'hm', s.hm_login)
    FROM operator_session s JOIN operator o ON o.id = s.operator_id
    WHERE s.login_at >= ${r.from} AND s.login_at < ${r.to}
    UNION ALL
    SELECT 's' || s.id || 'o', s.logout_at, 'tablet_out', s.operator_id, o.full_name, 'operator',
           'tablet_logout', 'unit', s.unit_id, NULL, NULL,
           jsonb_build_object('shift', s.shift_code, 'hm', s.hm_logout)
    FROM operator_session s JOIN operator o ON o.id = s.operator_id
    WHERE s.logout_at >= ${r.from} AND s.logout_at < ${r.to}`
}

type Row = {
  id: string
  at: Date
  kind: ActivityKind
  actorId: string | null
  actorName: string | null
  actorRole: string | null
  action: string
  entity: string | null
  entityId: string | null
  ip: string | null
  ua: string | null
  data: Record<string, unknown>
  total: number
}

export async function listActivity(
  r: Range,
  coreEvents: CoreEvent[],
  accounts: AccountName[],
  f: ActivityFilterSql,
): Promise<{ items: ActivityItem[]; total: number }> {
  const sql = db()
  // % dan _ dari pengguna dicari apa adanya, bukan wildcard
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
  const rows = await sql<Row[]>`
    WITH ev AS (${events(sql, r, coreEvents, accounts)})
    SELECT ev.*, count(*) OVER ()::int AS total
    FROM ev
    WHERE kind = ANY(${[...f.kinds]}::text[])
      ${f.user ? sql`AND actor_id = ${f.user}` : sql``}
      ${
        like
          ? sql`AND (actor_id ILIKE ${like} OR actor_name ILIKE ${like} OR action ILIKE ${like}
                 OR entity_id ILIKE ${like} OR ip ILIKE ${like} OR data->>'username' ILIKE ${like})`
          : sql``
      }
    ORDER BY at DESC, id DESC
    LIMIT ${f.limit}`
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map((x) => ({
      id: x.id,
      at: x.at.toISOString(),
      kind: x.kind,
      actor: x.actorId ? { id: x.actorId, name: x.actorName, role: x.actorRole } : null,
      action: x.action,
      entity: x.entity,
      entityId: x.entityId,
      ip: x.ip,
      ua: x.ua,
      data: x.data ?? {},
    })),
  }
}

/** Angka ringkas periode (tanpa filter jenis/pengguna/cari). */
export async function summarize(
  r: Range,
  coreEvents: CoreEvent[],
  accounts: AccountName[],
): Promise<ActivitySummary> {
  const sql = db()
  const [s] = await sql<ActivitySummary[]>`
    WITH ev AS (${events(sql, r, coreEvents, accounts)})
    SELECT count(*) FILTER (WHERE kind = 'login')::int AS logins,
           count(*) FILTER (WHERE kind = 'login_failed')::int AS failed,
           count(DISTINCT actor_id) FILTER (WHERE kind = 'login')::int AS users,
           count(*) FILTER (WHERE kind = 'change')::int AS changes,
           count(*) FILTER (WHERE kind = 'tablet_in')::int AS tablet
    FROM ev`
  return s ?? { logins: 0, failed: 0, users: 0, changes: 0, tablet: 0 }
}

/** Pilihan filter Pengguna: akun yang punya akses ke site ini, dan akun lain yang punya baris di periode ini. */
export async function listUsers(
  r: Range,
  coreEvents: CoreEvent[],
  accounts: AccountName[],
): Promise<ActivityUser[]> {
  const sql = db()
  const actors = [...new Set(coreEvents.flatMap((e) => e.actor ?? []))]
  return sql<ActivityUser[]>`
    SELECT n.id, n.name, u.role
    FROM ${accountsTable(sql, accounts)} LEFT JOIN app_user u ON u.id = n.id
    WHERE u.id IS NOT NULL OR n.id = ANY(${actors}::text[])
       OR n.id IN (SELECT actor FROM audit_log WHERE ts >= ${r.from} AND ts < ${r.to})
    ORDER BY n.name`
}

import 'server-only'
import type { Db } from '@fms/db'
import {
  ACCESS_ACTIONS,
  type AccessAction,
  type AccessKey,
  type CustomBaseRole,
  type RoleChange,
  type RoleEdit,
  type RoleId,
} from '@fms/shared'
import { core } from '../../core-db'
import { db, type Tx } from '../../db'

/** Versi hak akses = id baris audit terakhir dari `ACCESS_ACTIONS` (0 kalau belum pernah diubah). */
export async function lastChange(
  sql: Db | Tx,
): Promise<{ version: number; at: Date | null; byName: string | null }> {
  const [r] = await sql<{ id: number; ts: Date; fullName: string | null }[]>`
    SELECT a.id, a.ts, u.full_name
    FROM core.audit_log a LEFT JOIN core.account u ON u.id = a.actor
    WHERE a.action IN ${sql(ACCESS_ACTIONS)}
    ORDER BY a.id DESC LIMIT 1`
  return r ? { version: r.id, at: r.ts, byName: r.fullName } : { version: 0, at: null, byName: null }
}

/** Pengguna aktif di site ini saja, jadi lewat koneksi site. */
export async function userCounts(): Promise<Partial<Record<RoleId, number>>> {
  const rows = await db()<{ role: RoleId; n: number }[]>`
    SELECT role, count(*)::int AS n FROM app_user WHERE is_active GROUP BY role`
  return Object.fromEntries(rows.map((r) => [r.role, r.n]))
}

/** Akun per role di semua site, termasuk akses nonaktif (FK `RESTRICT` menahan hapus role selama ada). */
export async function usedByCounts(): Promise<Partial<Record<RoleId, number>>> {
  const rows = await core()<{ roleId: RoleId; n: number }[]>`
    SELECT role_id, count(DISTINCT account_id)::int AS n FROM core.account_site GROUP BY role_id`
  return Object.fromEntries(rows.map((r) => [r.roleId, r.n]))
}

/** Role baru di kanan role bawaan; nomor di bawah 100 disisakan untuk role bawaan yang ditambah nanti. */
export async function insertRole(
  tx: Tx,
  p: { id: RoleId; name: string; baseRole: CustomBaseRole; homeKey: AccessKey },
): Promise<void> {
  await tx`INSERT INTO core.role (id, name, sort, home_key, base_role)
           SELECT ${p.id}, ${p.name}, greatest(max(sort) + 1, 100), ${p.homeKey}, ${p.baseRole} FROM core.role`
}

export async function updateRole(
  tx: Tx,
  p: { id: RoleId; name: string; baseRole: CustomBaseRole; actor: string },
): Promise<void> {
  await tx`UPDATE core.role SET name = ${p.name}, base_role = ${p.baseRole}, updated_at = now(), updated_by = ${p.actor}
           WHERE id = ${p.id}`
}

/** `role_access` ikut terhapus (CASCADE). Masih dipakai akun: galat 23503. */
export async function deleteRole(tx: Tx, id: RoleId): Promise<void> {
  await tx`DELETE FROM core.role WHERE id = ${id}`
}

/** Kunci baris role supaya dua simpan bersamaan berurutan (cek versi jadi aman). */
export async function lockRoles(tx: Tx): Promise<void> {
  await tx`SELECT id FROM core.role ORDER BY id FOR UPDATE`
}

export async function writeRoleAccess(
  tx: Tx,
  p: { roleId: RoleId; keys: readonly AccessKey[]; homeKey: AccessKey; actor: string },
): Promise<void> {
  await tx`DELETE FROM core.role_access WHERE role_id = ${p.roleId}`
  if (p.keys.length > 0) {
    // Set: kunci kembar dari klien melanggar kunci utama
    await tx`INSERT INTO core.role_access ${tx([...new Set(p.keys)].map((k) => ({ roleId: p.roleId, accessKey: k })))}`
  }
  await tx`UPDATE core.role SET home_key = ${p.homeKey}, updated_at = now(), updated_by = ${p.actor}
           WHERE id = ${p.roleId}`
}

type HistoryRow = {
  id: number
  ts: Date
  byName: string | null
  action: AccessAction
  data: { changes?: RoleChange[] } & Partial<RoleEdit>
}

export async function listHistory(limit: number): Promise<HistoryRow[]> {
  const sql = core()
  return sql<HistoryRow[]>`
    SELECT a.id, a.ts, u.full_name AS by_name, a.action, a.data
    FROM core.audit_log a LEFT JOIN core.account u ON u.id = a.actor
    WHERE a.action IN ${sql(ACCESS_ACTIONS)}
    ORDER BY a.id DESC LIMIT ${limit}`
}

import 'server-only'
import type { Db } from '@fms/db'
import type { AccessKey, Role, RoleChange } from '@fms/shared'
import { core } from '../../core-db'
import { db, type Tx } from '../../db'

/** Versi hak akses = id baris audit `access_update` terakhir (0 kalau belum pernah diubah). */
export async function lastChange(
  sql: Db | Tx,
): Promise<{ version: number; at: Date | null; byName: string | null }> {
  const [r] = await sql<{ id: number; ts: Date; fullName: string | null }[]>`
    SELECT a.id, a.ts, u.full_name
    FROM core.audit_log a LEFT JOIN core.account u ON u.id = a.actor
    WHERE a.action = 'access_update'
    ORDER BY a.id DESC LIMIT 1`
  return r ? { version: r.id, at: r.ts, byName: r.fullName } : { version: 0, at: null, byName: null }
}

export async function roleRows(): Promise<{ id: Role; name: string; sort: number }[]> {
  return core()<
    { id: Role; name: string; sort: number }[]
  >`SELECT id, name, sort FROM core.role ORDER BY sort`
}

/** Pengguna aktif di site ini saja, jadi lewat koneksi site. */
export async function userCounts(): Promise<Partial<Record<Role, number>>> {
  const rows = await db()<{ role: Role; n: number }[]>`
    SELECT role, count(*)::int AS n FROM app_user WHERE is_active GROUP BY role`
  return Object.fromEntries(rows.map((r) => [r.role, r.n]))
}

/** Kunci baris role supaya dua simpan bersamaan berurutan (cek versi jadi aman). */
export async function lockRoles(tx: Tx): Promise<void> {
  await tx`SELECT id FROM core.role ORDER BY id FOR UPDATE`
}

export async function writeRoleAccess(
  tx: Tx,
  p: { roleId: Role; keys: readonly AccessKey[]; homeKey: AccessKey; actor: string },
): Promise<void> {
  await tx`DELETE FROM core.role_access WHERE role_id = ${p.roleId}`
  if (p.keys.length > 0) {
    await tx`INSERT INTO core.role_access ${tx(p.keys.map((k) => ({ roleId: p.roleId, accessKey: k })))}`
  }
  await tx`UPDATE core.role SET home_key = ${p.homeKey}, updated_at = now(), updated_by = ${p.actor}
           WHERE id = ${p.roleId}`
}

export async function insertAccessAudit(
  tx: Tx,
  p: { actor: string; changes: RoleChange[] },
): Promise<number> {
  const [r] = await tx<{ id: number }[]>`
    INSERT INTO core.audit_log (actor, action, entity, entity_id, data)
    VALUES (${p.actor}, 'access_update', 'role', ${p.changes.map((c) => c.roleId).join(',')},
            ${tx.json({ changes: p.changes } as never)})
    RETURNING id`
  if (!r) throw new Error('audit hak akses gagal ditulis')
  return r.id
}

export async function listHistory(
  limit: number,
): Promise<{ id: number; ts: Date; byName: string | null; data: { changes?: RoleChange[] } }[]> {
  return core()<{ id: number; ts: Date; byName: string | null; data: { changes?: RoleChange[] } }[]>`
    SELECT a.id, a.ts, u.full_name AS by_name, a.data
    FROM core.audit_log a LEFT JOIN core.account u ON u.id = a.actor
    WHERE a.action = 'access_update'
    ORDER BY a.id DESC LIMIT ${limit}`
}

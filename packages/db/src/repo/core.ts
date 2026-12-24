/** Akun, hak akses site, dan daftar site di schema `core`. Semua fungsi menerima koneksi core, bukan site. */
import type { Db, DbTx } from '../client'

export type SiteRow = { id: string; name: string; redisDb: number; sort: number; isActive: boolean }
export type AccountRow = {
  id: string
  fullName: string
  title: string | null
  isActive: boolean
  globalRole: 'developer' | 'central_admin' | null
  isDemo: boolean
  mustChangePassword: boolean
}
export type SiteGrant = { siteId: string; roleId: string; baseRole: string; isActive: boolean }

/** Semua site, termasuk yang nonaktif. */
export async function listSites(core: Db): Promise<SiteRow[]> {
  return core<SiteRow[]>`SELECT id, name, redis_db, sort, is_active FROM core.site ORDER BY sort, id`
}

export async function findAccount(
  core: Db,
  id: string,
): Promise<(AccountRow & { passwordHash: string }) | null> {
  const [row] = await core<(AccountRow & { passwordHash: string })[]>`
    SELECT id, full_name, title, is_active, global_role, is_demo, must_change_password, password_hash
    FROM core.account WHERE id = ${id}`
  return row ?? null
}

/**
 * Site yang bisa dibuka akun ini. Punya `global_role`: semua site aktif, tanpa melihat `account_site`.
 * Status akunnya sendiri tidak dicek di sini (`findAccount`).
 */
export async function listGrants(core: Db, accountId: string): Promise<SiteGrant[]> {
  return core<SiteGrant[]>`
    SELECT s.id AS site_id, r.id AS role_id, r.base_role,
           s.is_active AND (a.global_role IS NOT NULL OR x.is_active) AS is_active
    FROM core.account a
    CROSS JOIN core.site s
    LEFT JOIN core.account_site x ON x.account_id = a.id AND x.site_id = s.id
    JOIN core.role r ON r.id = coalesce(a.global_role, x.role_id)
    WHERE a.id = ${accountId} AND (a.global_role IS NULL OR s.is_active)
    ORDER BY s.sort, s.id`
}

/** Akun untuk Masuk cepat di halaman login: demo dan aktif. */
export async function listQuickLogins(
  core: Db,
): Promise<{ id: string; fullName: string; title: string | null }[]> {
  return core<{ id: string; fullName: string; title: string | null }[]>`
    SELECT id, full_name, title FROM core.account WHERE is_demo AND is_active ORDER BY created_at, id`
}

export async function insertCoreAudit(
  core: Db | DbTx,
  e: {
    siteId: string | null
    actor: string | null
    action: string
    entity?: string
    entityId?: string
    data?: Record<string, unknown>
  },
): Promise<void> {
  await core`INSERT INTO core.audit_log (site_id, actor, action, entity, entity_id, data)
    VALUES (${e.siteId}, ${e.actor}, ${e.action}, ${e.entity ?? null}, ${e.entityId ?? null},
            ${core.json((e.data ?? {}) as never)})`
}

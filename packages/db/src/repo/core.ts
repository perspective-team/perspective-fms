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

export type QuickLogin = { enabled: boolean; updatedBy: string | null; updatedAt: string | null }

/** Saklar Masuk cepat: mati = akun demo tidak bisa masuk dan sesinya tidak sah. Tanpa baris = mati. */
export async function loadQuickLogin(core: Db): Promise<QuickLogin> {
  const [row] = await core<{ enabled: boolean; updatedBy: string | null; updatedAt: Date | null }[]>`
    SELECT quick_login_enabled AS enabled, updated_by, updated_at FROM core.app_setting`
  return {
    enabled: row?.enabled ?? false,
    updatedBy: row?.updatedBy ?? null,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  }
}

export async function quickLoginEnabled(core: Db): Promise<boolean> {
  return (await loadQuickLogin(core)).enabled
}

/** Simpan saklar dan auditnya sekaligus. Nilai yang sama tidak menulis apa pun. */
export async function setQuickLogin(core: Db, enabled: boolean, actor: string): Promise<void> {
  await core.begin(async (tx) => {
    await tx`INSERT INTO core.app_setting DEFAULT VALUES ON CONFLICT DO NOTHING`
    // dikunci: dua orang menekan bersamaan, yang kedua melihat nilai baru dan tidak menulis lagi
    const [row] = await tx<{ enabled: boolean }[]>`
      SELECT quick_login_enabled AS enabled FROM core.app_setting FOR UPDATE`
    if (row?.enabled === enabled) return
    await tx`UPDATE core.app_setting
      SET quick_login_enabled = ${enabled}, updated_by = ${actor}, updated_at = now()`
    await insertCoreAudit(tx, {
      siteId: null,
      actor,
      action: 'quick_login_update',
      entity: 'app_setting',
      entityId: 'quick_login',
      data: { from: !enabled, to: enabled },
    })
  })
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

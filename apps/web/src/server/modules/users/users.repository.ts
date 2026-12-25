import 'server-only'
import type { Db } from '@fms/db'
import { GLOBAL_ROLES, type GlobalRole, type RoleId, type UserAdminRow, type UserGrant } from '@fms/shared'
import type { Tx } from '../../db'

/** Akun dan semua baris aksesnya, termasuk yang nonaktif. Belum disaring untuk pemanggil. */
export type AccountGrants = Omit<UserAdminRow, 'otherSites' | 'denied'>

/** `id`: satu akun saja. `siteIds`: cuma akun tanpa role global yang punya baris di salah satu site itu. */
export async function listAccounts(
  sql: Db | Tx,
  f: { id?: string; siteIds?: readonly string[] },
): Promise<AccountGrants[]> {
  return sql<AccountGrants[]>`
    SELECT a.id, a.full_name, a.title, a.is_active, a.global_role, a.is_demo, a.must_change_password,
           coalesce((SELECT jsonb_agg(jsonb_build_object('siteId', x.site_id, 'roleId', x.role_id,
                                                         'isActive', x.is_active) ORDER BY s.sort, s.id)
                     FROM core.account_site x JOIN core.site s ON s.id = x.site_id
                     WHERE x.account_id = a.id), '[]') AS grants
    FROM core.account a
    WHERE true
      ${f.id === undefined ? sql`` : sql`AND a.id = ${f.id}`}
      ${
        f.siteIds
          ? sql`AND a.global_role IS NULL AND EXISTS (SELECT 1 FROM core.account_site x
                WHERE x.account_id = a.id AND x.site_id = ANY(${[...f.siteIds]}::text[]))`
          : sql``
      }
    ORDER BY a.full_name, a.id`
}

/** Antrean semua perubahan akun, sampai transaksinya selesai. */
export async function lockAccounts(tx: Tx): Promise<void> {
  await tx`SELECT pg_advisory_xact_lock(hashtext('fms.core.accounts'))`
}

/**
 * Kunci baris akun: `make user-add` dan ganti password tidak lewat `lockAccounts`. NO KEY supaya cek foreign key ke
 * `core.account` (simpan role, audit) tidak ikut menunggu dan saling mengunci.
 */
export async function lockAccount(tx: Tx, id: string): Promise<AccountGrants | null> {
  await tx`SELECT 1 FROM core.account WHERE id = ${id} FOR NO KEY UPDATE`
  return (await listAccounts(tx, { id }))[0] ?? null
}

/** Role di `ids` yang boleh dipakai per site. Dikunci supaya tidak dihapus sebelum aksesnya tersimpan. */
export async function lockSiteRoles(tx: Tx, ids: readonly RoleId[]): Promise<RoleId[]> {
  const rows = await tx<{ id: RoleId }[]>`
    SELECT id FROM core.role WHERE id = ANY(${[...ids]}::text[]) AND id <> ALL(${[...GLOBAL_ROLES]}::text[])
    ORDER BY id FOR KEY SHARE`
  return rows.map((r) => r.id)
}

/** false = username sudah dipakai. */
export async function insertAccount(
  tx: Tx,
  p: { id: string; fullName: string; title: string | null; globalRole: GlobalRole | null; hash: string },
): Promise<boolean> {
  const rows = await tx`
    INSERT INTO core.account (id, full_name, title, global_role, password_hash, must_change_password)
    VALUES (${p.id}, ${p.fullName}, ${p.title}, ${p.globalRole}, ${p.hash}, true)
    ON CONFLICT DO NOTHING RETURNING id`
  return rows.length > 0
}

export async function saveGrant(tx: Tx, id: string, g: UserGrant): Promise<void> {
  await tx`INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
    VALUES (${id}, ${g.siteId}, ${g.roleId}, ${g.isActive})
    ON CONFLICT (account_id, site_id) DO UPDATE SET role_id = EXCLUDED.role_id, is_active = EXCLUDED.is_active`
}

export async function setActive(tx: Tx, id: string, isActive: boolean): Promise<void> {
  await tx`UPDATE core.account SET is_active = ${isActive} WHERE id = ${id}`
}

export async function setTemporaryPassword(tx: Tx, id: string, hash: string): Promise<void> {
  await tx`UPDATE core.account SET password_hash = ${hash}, must_change_password = true WHERE id = ${id}`
}

export async function setGlobalRole(tx: Tx, id: string, globalRole: GlobalRole | null): Promise<void> {
  await tx`UPDATE core.account SET global_role = ${globalRole} WHERE id = ${id}`
}

/**
 * Baris nonaktif di semua site: namanya tetap tampil di riwayat tiap site, dan akses dari sebelum jadi global tidak
 * hidup lagi. Baris baru memakai role bawaan supaya tidak menahan penghapusan role buatan sendiri.
 */
export async function closeAllSites(tx: Tx, id: string): Promise<void> {
  await tx`INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
    SELECT ${id}, id, 'dispatcher', false FROM core.site
    ON CONFLICT (account_id, site_id) DO UPDATE SET is_active = false`
}

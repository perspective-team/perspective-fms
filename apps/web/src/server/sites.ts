import 'server-only'
import { type AccountRow, findAccount, listGrants, type SiteRow } from '@fms/db'
import { core } from './core-db'
import { type SiteCtx, sites } from './site-context'

export type AccountSite = SiteRow & { roleId: string; baseRole: string }

/** Site aktif dengan id ini, dari daftar site yang di-cache 10 detik. */
export async function findSite(id: string): Promise<SiteCtx | null> {
  const s = (await sites()).find((r) => r.id === id && r.isActive)
  return s ? { id: s.id, name: s.name, redisDb: s.redisDb } : null
}

/**
 * Akun aktif dan site yang boleh dibukanya, urut `sort`. Akses sengaja tidak di-cache: dicabut = berlaku di request
 * berikutnya. Daftar site yang di-cache cuma dipakai untuk nama, aktif tidaknya site ikut dari `listGrants`.
 */
export async function accountSites(
  accountId: string,
): Promise<{ account: AccountRow | null; sites: AccountSite[] }> {
  const [found, grants, all] = await Promise.all([
    findAccount(core(), accountId),
    listGrants(core(), accountId),
    sites(),
  ])
  if (!found?.isActive) return { account: null, sites: [] }
  const { passwordHash: _, ...account } = found
  return {
    account,
    sites: grants.flatMap((g) => {
      const row = g.isActive && all.find((s) => s.id === g.siteId)
      return row ? [{ ...row, roleId: g.roleId, baseRole: g.baseRole }] : []
    }),
  }
}

/** Site yang dibuka kalau alamatnya tanpa site: yang terakhir dibuka kalau masih boleh, selain itu yang pertama. */
export function landingSite(sites: { id: string }[], last: string | undefined): string | null {
  return (sites.find((s) => s.id === last) ?? sites[0])?.id ?? null
}

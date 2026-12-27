import 'server-only'
import { createHash } from 'node:crypto'
import { type AccountRow, findAccount, listGrants, quickLoginEnabled, type SiteRow } from '@fms/db'
import { core } from './core-db'
import { sites } from './site-context'

export { findSite } from './site-context'

export type AccountSite = SiteRow & { roleId: string; baseRole: string }

/** Isi cookie `fms_session`. `pw` = tanda hash password saat login: password diganti atau direset = semua sesi lama mati. */
export type SessionCookie = {
  userId: string
  pw: string
  /** saat login dan terakhir diperpanjang (epoch ms), lihat `renewSession` */
  loginAt?: number
  renewedAt?: number
}

/** Tanda pendek dari hash password. Hash-nya sendiri tidak pernah keluar server, juga tidak di cookie. */
export function passwordStamp(hash: string): string {
  return createHash('sha256').update(hash).digest('hex').slice(0, 16)
}

/**
 * Satu-satunya pengecekan "cookie ini masih akun yang sah". null = akun tidak ada, nonaktif, passwordnya sudah
 * bukan yang dipakai saat login, atau akun demo selama Masuk cepat mati. Yang wajib ganti password tetap dibalas: pemanggil melihat `mustChangePassword`.
 */
export async function activeAccount(c: Partial<SessionCookie>): Promise<AccountRow | null> {
  if (!c.userId || !c.pw) return null
  const found = await findAccount(core(), c.userId)
  if (!found?.isActive || passwordStamp(found.passwordHash) !== c.pw) return null
  if (found.isDemo && !(await quickLoginEnabled(core()))) return null
  const { passwordHash: _, ...account } = found
  return account
}

/**
 * Akun aktif dan site yang boleh dibukanya, urut `sort`; kosong selama akunnya wajib ganti password. Akses sengaja tidak di-cache: dicabut = berlaku di request
 * berikutnya. Daftar site yang di-cache cuma dipakai untuk nama, aktif tidaknya site ikut dari `listGrants`.
 */
export async function accountSites(
  c: Partial<SessionCookie>,
): Promise<{ account: AccountRow | null; sites: AccountSite[] }> {
  if (!c.userId) return { account: null, sites: [] }
  // dibuka dulu: kalau gagal di tengah daftar, `activeAccount` yang sudah jalan ditinggal tanpa penangkap error
  const db = core()
  const [account, grants, all] = await Promise.all([activeAccount(c), listGrants(db, c.userId), sites()])
  if (!account || account.mustChangePassword) return { account, sites: [] }
  return {
    account,
    sites: grants.flatMap((g) => {
      const row = g.isActive && all.find((s) => s.id === g.siteId)
      return row ? [{ ...row, roleId: g.roleId, baseRole: g.baseRole }] : []
    }),
  }
}

/**
 * Halaman pertama akun ini: sesudah login tanpa `next`, dan alamat `/`. Akun tanpa site ikut ke /sites, yang
 * menjelaskan keadaannya; mengirimnya ke /login berputar terus.
 */
export function landingPath(
  a: Pick<AccountRow, 'mustChangePassword' | 'globalRole'>,
  sites: { id: string }[],
): string {
  if (a.mustChangePassword) return '/password'
  const [only, second] = sites
  return a.globalRole || !only || second ? '/sites' : `/${only.id}`
}

/** Site untuk halaman yang alamatnya tanpa site (`/live`): yang terakhir dibuka kalau masih boleh, selain itu yang pertama. */
export function landingSite(sites: { id: string }[], last: string | undefined): string | null {
  return (sites.find((s) => s.id === last) ?? sites[0])?.id ?? null
}

import 'server-only'
import type { AccountRow } from '@fms/db'
import { isReadOnlyRole } from '@fms/domain'
import type { BuiltinRole, RoleId } from '@fms/shared'
import { getIronSession, type SessionOptions } from 'iron-session'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { tr } from '@/lib/i18n'
import { env } from '../env'
import { Errors, isReadRequest } from '../http'
import { applyRequestSite, requestSite } from '../site-context'
import { type AccountSite, accountSites, landingSite } from '../sites'

export type ControlSession = { userId: string; name: string; role: RoleId; baseRole: BuiltinRole }
/** Isi cookie `fms_session`. Cookie lama masih memuat role dan nama: tidak pernah dibaca. */
export type ControlCookie = Partial<Pick<ControlSession, 'userId'>>
export type TabletSession = { siteId: string; unitId: string; operatorId: string; sessionId: number }

export const CONTROL_COOKIE = 'fms_session'
export const TABLET_COOKIE = 'fms_tablet'
export const LAST_SITE_COOKIE = 'fms_last_site'

/** 12 jam + jeda, cukup untuk satu shift. */
const TTL_S = 13 * 60 * 60

export function controlSessionOptions(): SessionOptions {
  const e = env()
  return {
    cookieName: CONTROL_COOKIE,
    password: e.SESSION_SECRET,
    ttl: TTL_S,
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: e.COOKIE_SECURE, path: '/' },
  }
}

export function tabletSessionOptions(): SessionOptions {
  const e = env()
  return {
    cookieName: TABLET_COOKIE,
    password: e.SESSION_SECRET,
    ttl: TTL_S,
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: e.COOKIE_SECURE, path: '/' },
  }
}

export async function controlSession() {
  return getIronSession<ControlCookie>(await cookies(), controlSessionOptions())
}

export async function tabletSession() {
  return getIronSession<Partial<TabletSession>>(await cookies(), tabletSessionOptions())
}

/** Site terakhir yang dibuka di browser ini. Cuma pilihan awal, aksesnya tetap dicek. */
export async function lastSite(): Promise<string | undefined> {
  return (await cookies()).get(LAST_SITE_COOKIE)?.value
}

/** Akun di cookie dan site yang boleh dibukanya, dibaca dari core tiap request. */
export async function currentAccess() {
  const { userId } = await controlSession()
  return userId ? accountSites(userId) : { account: null, sites: [] }
}

/** Akun yang sedang login, tanpa melihat site. null = belum login atau akunnya nonaktif. */
export async function currentAccount(): Promise<AccountRow | null> {
  return (await currentAccess()).account
}

/** Site yang dibuka kalau alamatnya tanpa site. null = belum login, atau tidak punya site. */
export async function currentLanding(): Promise<string | null> {
  return landingSite((await currentAccess()).sites, await lastSite())
}

/** Akun ini di satu site. null = tidak punya akses ke sana. */
function userAt(siteId: string, account: AccountRow, sites: AccountSite[]): ControlSession | null {
  const site = sites.find((s) => s.id === siteId)
  if (!site) return null
  return {
    userId: account.id,
    name: account.fullName,
    role: site.roleId,
    baseRole: site.baseRole as BuiltinRole,
  }
}

/** 401 = tanpa akun. 404 = tanpa akses, sama dengan site yang tidak ada, supaya nama site lain tidak ketahuan. */
async function resolveUser(): Promise<ControlSession | 401 | 404> {
  const { account, sites } = await currentAccess()
  if (!account) return 401
  const { id } = await requestSite()
  return userAt(id, account, sites) ?? 404
}

/**
 * Baris pertama layout dan halaman di `app/(app)` yang membaca data site: pasang site, lalu cek akses akun.
 * Halaman mengecek sendiri karena Next bisa melewati layout. Tanpa akun ke /login, tanpa akses 404.
 */
export async function enterSite(): Promise<{ siteId: string; user: ControlSession; sites: AccountSite[] }> {
  const { id } = await applyRequestSite()
  const { account, sites } = await currentAccess()
  if (!account) redirect('/login')
  const user = userAt(id, account, sites)
  if (!user) notFound()
  return { siteId: id, user, sites }
}

/** User control room di site request ini, atau null. Role dan status aktif selalu dari core, bukan dari cookie. */
export async function currentUser(): Promise<ControlSession | null> {
  const u = await resolveUser()
  return typeof u === 'number' ? null : u
}

/**
 * Wajib login dan punya akses ke site request ini (untuk controller API). Satu-satunya tempat role yang cuma
 * melihat ditahan: semua method selain GET dan HEAD ditolak 403. Rute auth dan tablet tidak lewat sini.
 */
export async function requireUser(): Promise<ControlSession> {
  const u = await resolveUser()
  if (u === 401) throw Errors.unauthorized()
  if (u === 404) throw Errors.notFound(tr('Site'))
  if (isReadOnlyRole(u.role) && !isReadRequest()) throw Errors.readOnly()
  return u
}

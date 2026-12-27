import 'server-only'
import type { AccountRow } from '@fms/db'
import { isReadOnlyRole } from '@fms/domain'
import type { BuiltinRole, RoleId } from '@fms/shared'
import { getIronSession, type SessionOptions, unsealData } from 'iron-session'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { tr } from '@/lib/i18n'
import { env } from '../env'
import { Errors, isReadRequest } from '../http'
import { applyRequestSite, requestSite } from '../site-context'
import { type AccountSite, accountSites, landingPath, type SessionCookie } from '../sites'

export type ControlSession = { userId: string; name: string; role: RoleId; baseRole: BuiltinRole }
/** Menu lintas site di menu akun. */
export type AccountLinks = { sites: boolean; users: boolean }
export type TabletSession = { siteId: string; unitId: string; operatorId: string; sessionId: number }
/** Isi cookie tablet: sesi + kapan terakhir disimpan (epoch ms). */
type TabletCookie = TabletSession & { renewedAt: number }

export const CONTROL_COOKIE = 'fms_session'
export const TABLET_COOKIE = 'fms_tablet'
export const LAST_SITE_COOKIE = 'fms_last_site'

/** Stream yang terbuka mengecek ulang akses akunnya tiap sekian. */
export const SSE_RECHECK_MS = 30_000
/** Sekian putaran berturut-turut tanpa pengecekan yang berhasil: stream ditutup. */
export const SSE_MAX_MISSED = 10

/** 12 jam + jeda, cukup untuk satu shift. Cookie tablet diperpanjang selama sesinya terbuka (`requireTablet`). */
export const TTL_S = 13 * 60 * 60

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
  return getIronSession<Partial<SessionCookie>>(await cookies(), controlSessionOptions())
}

/** Sesi yang diperpanjang terus tetap berakhir sekian lama sesudah login: cookie yang dicuri tidak berlaku selamanya. */
export const RENEW_MAX_MS = 30 * 24 * 3_600_000

/** Perpanjang masa berlaku cookie yang sedang dipakai, paling sering sekali sejam. Akun dan password tetap dicek tiap request. */
export async function renewSession(now = Date.now()): Promise<void> {
  const session = await controlSession()
  if (!session.userId || now - (session.loginAt ?? 0) > RENEW_MAX_MS) return
  if (now - (session.renewedAt ?? 0) < 3_600_000) return
  session.renewedAt = now
  await session.save()
}

/** Buka cookie control room yang masih tersegel. Rusak atau lewat masa berlakunya = kosong. */
export async function openControlCookie(sealed: string): Promise<Partial<SessionCookie>> {
  const { password, ttl } = controlSessionOptions()
  return unsealData<Partial<SessionCookie>>(sealed, { password, ttl }).catch(() => ({}))
}

export async function tabletSession() {
  return getIronSession<Partial<TabletCookie>>(await cookies(), tabletSessionOptions())
}

/** Site terakhir yang dibuka di browser ini. Cuma pilihan awal, aksesnya tetap dicek. */
export async function lastSite(): Promise<string | undefined> {
  return (await cookies()).get(LAST_SITE_COOKIE)?.value
}

/**
 * Akun di cookie dan site yang boleh dibukanya, dibaca dari core tiap request. `cache`: layout dan halamannya cukup
 * membaca sekali. Di route handler `cache` tidak berlaku, tiap panggilan membaca lagi.
 */
export const currentAccess = cache(async () => {
  const session = await controlSession()
  return session.userId ? accountSites(session) : { account: null, sites: [] }
})

/** Akun yang sedang login, tanpa melihat site. null = belum login atau akunnya nonaktif. */
export async function currentAccount(): Promise<AccountRow | null> {
  return (await currentAccess()).account
}

/** Wajib login (untuk API global), berikut site yang boleh dibuka. Akun yang wajib ganti password ditolak 403. */
export async function requireAccountSites(): Promise<{ account: AccountRow; sites: AccountSite[] }> {
  const { account, sites } = await currentAccess()
  if (!account) throw Errors.unauthorized()
  if (account.mustChangePassword) throw Errors.passwordChangeRequired()
  return { account, sites }
}

/** [requireAccountSites] untuk pemanggil yang cuma butuh akunnya. */
export async function requireAccount(): Promise<AccountRow> {
  return (await requireAccountSites()).account
}

/** Halaman pertama akun yang sedang login (`landingPath`). null = belum login. */
export async function currentLanding(): Promise<string | null> {
  const { account, sites } = await currentAccess()
  return account && landingPath(account, sites)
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

/** Seperti [currentUser] untuk cookie dan site yang disimpan pemanggil: di timer, `cookies()` tidak tersedia. */
export async function userForSite(c: Partial<SessionCookie>, siteId: string): Promise<ControlSession | null> {
  const { account, sites } = await accountSites(c)
  return account && userAt(siteId, account, sites)
}

/** 401 = tanpa akun. 403 = wajib ganti password. 404 = tanpa akses, sama dengan site yang tidak ada, supaya nama site lain tidak ketahuan. */
async function resolveUser(): Promise<ControlSession | 401 | 403 | 404> {
  const { account, sites } = await currentAccess()
  if (!account) return 401
  if (account.mustChangePassword) return 403
  const { id } = await requestSite()
  return userAt(id, account, sites) ?? 404
}

/**
 * Baris pertama layout dan halaman di `app/(app)` yang membaca data site: pasang site, lalu cek akses akun.
 * Halaman mengecek sendiri karena Next bisa melewati layout. Tanpa akun ke /login, wajib ganti
 * password ke /password, tanpa akses 404.
 */
export async function enterSite(): Promise<{
  siteId: string
  user: ControlSession
  account: AccountRow
  sites: AccountSite[]
}> {
  const { id } = await applyRequestSite()
  const { account, sites } = await currentAccess()
  if (!account) redirect('/login')
  if (account.mustChangePassword) redirect('/password')
  const user = userAt(id, account, sites)
  if (!user) notFound()
  return { siteId: id, user, account, sites }
}

/**
 * Baris pertama layout dan halaman di `app/(core)`, yang tidak punya site. Halaman mengecek sendiri karena layout
 * tidak jalan ulang saat pindah halaman.
 */
export async function pageAccount(): Promise<AccountRow> {
  const account = await currentAccount()
  if (!account) redirect('/login')
  if (account.mustChangePassword) redirect('/password')
  return account
}

/** Halaman lintas site yang boleh dibuka akun ini. Sama dengan pintu `GET /api/users`: role global atau admin di satu site. */
export function accountLinks(account: AccountRow, sites: AccountSite[]): AccountLinks {
  return {
    sites: landingPath(account, sites) === '/sites',
    users: account.globalRole !== null || sites.some((s) => s.roleId === 'admin'),
  }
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
  if (u === 403) throw Errors.passwordChangeRequired()
  if (u === 404) throw Errors.notFound(tr('Site'))
  if (isReadOnlyRole(u.role) && !isReadRequest()) throw Errors.readOnly()
  return u
}

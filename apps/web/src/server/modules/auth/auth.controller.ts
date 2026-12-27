import 'server-only'
import { safeNextPath } from '@/lib/nav'
import { withSite } from '@/lib/site-path'
import { controlSession, currentAccess, currentAccount, lastSite } from '../../auth/session'
import { env } from '../../env'
import { Errors, ok, parseJson } from '../../http'
import { accountSites, landingPath, landingSite, type SessionCookie } from '../../sites'
import { loginSchema, passwordSchema } from './auth.schema'
import * as service from './auth.service'

/** IP klien. Header proxy hanya dipercaya kalau TRUST_PROXY=true, pakai entri paling kanan (ditambah proxy kita). */
function clientIp(req: Request): string {
  if (!env().TRUST_PROXY) return 'direct'
  const xff = req.headers.get('x-forwarded-for')
  return xff?.split(',').at(-1)?.trim() || 'direct'
}

/** Tujuan sesudah login. `next` cuma dipakai kalau sah dan site-nya boleh dibuka, selain itu `landingPath`. */
async function redirectTarget(cookie: SessionCookie, rawNext?: string): Promise<string> {
  const { account, sites } = await accountSites(cookie)
  // dinonaktifkan persis saat login: `/` membawanya kembali ke /login
  if (!account) return '/'
  const next = safeNextPath(rawNext)
  const site = next?.site ?? landingSite(sites, await lastSite())
  return next && sites.some((s) => s.id === site) ? withSite(site, next.path) : landingPath(account, sites)
}

async function saveSession(cookie: SessionCookie): Promise<void> {
  const session = await controlSession()
  // buang sisa cookie lama (role, nama). Bukan destroy(): sesudah itu iron-session menolak save()
  for (const k of Object.keys(session)) delete session[k as 'userId']
  Object.assign(session, cookie, { loginAt: Date.now() })
  await session.save()
}

export async function loginController(req: Request) {
  const input = await parseJson(req, loginSchema)
  const user = await service.login(input, clientIp(req), req.headers.get('user-agent') ?? '')
  const cookie = { userId: user.id, pw: user.pw }
  const redirectTo = await redirectTarget(cookie, input.next)
  await saveSession(cookie)
  return ok({ user: { id: user.id, name: user.fullName }, redirectTo })
}

/** Bukan `requireUser()` atau `requireAccount()`: keduanya menolak akun yang justru harus ganti password di sini. */
export async function passwordController(req: Request) {
  const account = await currentAccount()
  if (!account) throw Errors.unauthorized()
  const input = await parseJson(req, passwordSchema)
  const pw = await service.changePassword(
    account.id,
    input,
    clientIp(req),
    req.headers.get('user-agent') ?? '',
  )
  const cookie = { userId: account.id, pw }
  await saveSession(cookie)
  return ok({ redirectTo: await redirectTarget(cookie) })
}

export async function logoutController(req: Request) {
  const session = await controlSession()
  // cookie mati (akun nonaktif, password berubah) tidak dicatat atas nama akunnya. Core gagal dibaca: tetap keluar
  const account = await currentAccount().catch(() => null)
  if (account) await service.recordLogout(account.id, clientIp(req), req.headers.get('user-agent') ?? '')
  session.destroy()
  return ok({ loggedOut: true })
}

export async function meController() {
  const { account, sites } = await currentAccess()
  if (!account) throw Errors.unauthorized()
  return ok({
    user: { id: account.id, name: account.fullName },
    mustChangePassword: account.mustChangePassword,
    sites: sites.map(({ id, name, roleId }) => ({ id, name, roleId })),
  })
}

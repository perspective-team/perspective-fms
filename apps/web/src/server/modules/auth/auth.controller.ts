import 'server-only'
import { safeNextPath } from '@/lib/nav'
import { withSite } from '@/lib/site-path'
import { controlSession, currentAccount, lastSite } from '../../auth/session'
import { env } from '../../env'
import { Errors, ok, parseJson } from '../../http'
import { accountSites, landingSite } from '../../sites'
import { loginSchema } from './auth.schema'
import * as service from './auth.service'

/** IP klien. Header proxy hanya dipercaya kalau TRUST_PROXY=true, pakai entri paling kanan (ditambah proxy kita). */
function clientIp(req: Request): string {
  if (!env().TRUST_PROXY) return 'direct'
  const xff = req.headers.get('x-forwarded-for')
  return xff?.split(',').at(-1)?.trim() || 'direct'
}

/** Tujuan sesudah login. `next` cuma dipakai kalau sah dan site-nya boleh dibuka, selain itu halaman awal site. */
async function redirectTarget(userId: string, rawNext: string | undefined): Promise<string> {
  const { sites } = await accountSites(userId)
  const landing = landingSite(sites, await lastSite())
  if (!landing) return '/'
  const next = safeNextPath(rawNext)
  const site = next?.site ?? landing
  return next && sites.some((s) => s.id === site) ? withSite(site, next.path) : `/${landing}`
}

export async function loginController(req: Request) {
  const input = await parseJson(req, loginSchema)
  const user = await service.login(input, clientIp(req), req.headers.get('user-agent') ?? '')
  const redirectTo = await redirectTarget(user.id, input.next)
  const session = await controlSession()
  // buang sisa cookie lama (role, nama). Bukan destroy(): sesudah itu iron-session menolak save()
  for (const k of Object.keys(session)) delete session[k as 'userId']
  session.userId = user.id
  await session.save()
  return ok({ user: { id: user.id, name: user.fullName }, redirectTo })
}

export async function logoutController(req: Request) {
  const session = await controlSession()
  if (session.userId)
    await service.recordLogout(session.userId, clientIp(req), req.headers.get('user-agent') ?? '')
  session.destroy()
  return ok({ loggedOut: true })
}

export async function meController() {
  const account = await currentAccount()
  if (!account) throw Errors.unauthorized()
  const { sites } = await accountSites(account.id)
  return ok({
    user: { id: account.id, name: account.fullName },
    sites: sites.map(({ id, name, roleId }) => ({ id, name, roleId })),
  })
}

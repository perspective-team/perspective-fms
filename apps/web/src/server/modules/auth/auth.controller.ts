import 'server-only'
import { accessKeysOf } from '@fms/domain'
import { homeFor } from '@/lib/nav'
import { getRoleAccess } from '../../auth/access'
import { controlSession, currentUser } from '../../auth/session'
import { env } from '../../env'
import { Errors, ok, parseJson } from '../../http'
import { loginSchema } from './auth.schema'
import * as service from './auth.service'

/** IP klien. Header proxy hanya dipercaya kalau TRUST_PROXY=true, pakai entri paling kanan (ditambah proxy kita). */
function clientIp(req: Request): string {
  if (!env().TRUST_PROXY) return 'direct'
  const xff = req.headers.get('x-forwarded-for')
  return xff?.split(',').at(-1)?.trim() || 'direct'
}

export async function loginController(req: Request) {
  const input = await parseJson(req, loginSchema)
  const user = await service.login(input, clientIp(req), req.headers.get('user-agent') ?? '')
  const session = await controlSession()
  session.userId = user.id
  session.role = user.role
  session.name = user.fullName
  await session.save()
  return ok({
    user: { id: user.id, name: user.fullName, role: user.role },
    redirectTo: homeFor(await getRoleAccess(), user.role) ?? '/login',
  })
}

export async function logoutController(req: Request) {
  const session = await controlSession()
  if (session.userId)
    await service.recordLogout(session.userId, clientIp(req), req.headers.get('user-agent') ?? '')
  session.destroy()
  return ok({ loggedOut: true })
}

export async function meController() {
  const user = await currentUser()
  if (!user) throw Errors.unauthorized()
  return ok({
    user: { id: user.userId, name: user.name, role: user.role },
    access: accessKeysOf(await getRoleAccess(), user.role),
  })
}

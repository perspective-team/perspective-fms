import 'server-only'
import { homeFor } from '@/lib/nav'
import { roleAccess } from '../../auth/access'
import { controlSession, currentUser } from '../../auth/session'
import { Errors, ok, parseJson } from '../../http'
import { loginSchema } from './auth.schema'
import * as service from './auth.service'

function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local'
}

export async function loginController(req: Request) {
  const input = await parseJson(req, loginSchema)
  const user = await service.login(input, clientIp(req))
  const session = await controlSession()
  session.userId = user.id
  session.role = user.role
  session.name = user.fullName
  await session.save()
  return ok({
    user: { id: user.id, name: user.fullName, role: user.role },
    redirectTo: homeFor(roleAccess(), user.role),
  })
}

export async function logoutController() {
  const session = await controlSession()
  if (session.userId) await service.recordLogout(session.userId)
  session.destroy()
  return ok({ loggedOut: true })
}

export async function meController() {
  const user = await currentUser()
  if (!user) throw Errors.unauthorized()
  const access = roleAccess()
  return ok({ user: { id: user.userId, name: user.name, role: user.role }, access: access[user.role] ?? [] })
}

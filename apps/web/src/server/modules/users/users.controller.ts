import 'server-only'
import { requireAccount } from '../../auth/session'
import { ok, parseJson } from '../../http'
import { createUserSchema, globalRoleSchema, grantSchema, statusSchema } from './users.schema'
import * as service from './users.service'

/** Balasan yang memuat password sementara: tidak boleh tersimpan di browser atau proxy. */
function secret<T>(data: T, status = 200) {
  const res = ok(data, status)
  res.headers.set('cache-control', 'no-store')
  return res
}

export async function listController() {
  const { id } = await requireAccount()
  return ok(await service.list(id))
}

export async function createController(req: Request) {
  const actor = await requireAccount()
  return secret(await service.create(actor.id, await parseJson(req, createUserSchema)), 201)
}

export async function grantController(req: Request, id: string, siteId: string) {
  const actor = await requireAccount()
  return ok({ user: await service.setGrant(actor.id, id, siteId, await parseJson(req, grantSchema)) })
}

export async function statusController(req: Request, id: string) {
  const actor = await requireAccount()
  return ok({ user: await service.setStatus(actor.id, id, (await parseJson(req, statusSchema)).isActive) })
}

export async function globalRoleController(req: Request, id: string) {
  const actor = await requireAccount()
  const { globalRole } = await parseJson(req, globalRoleSchema)
  return ok({ user: await service.setGlobalRole(actor.id, id, globalRole) })
}

export async function passwordController(id: string) {
  const actor = await requireAccount()
  return secret(await service.resetPassword(actor.id, id))
}

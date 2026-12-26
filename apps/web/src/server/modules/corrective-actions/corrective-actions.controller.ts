import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { siteNow } from '../units/units.controller'
import { actionCreateSchema, actionIdParam, actionPatchSchema } from './corrective-actions.schema'
import * as service from './corrective-actions.service'

// Kunci akses `performance`: yang bisa melihat pareto boleh mencatat dan menutup tindakannya.

/** GET /api/corrective-actions */
export async function listController() {
  await requireAccess('performance')
  return ok(await service.list(await siteNow()))
}

/** POST /api/corrective-actions */
export async function createController(req: Request) {
  const user = await requireAccess('performance')
  const input = await parseJson(req, actionCreateSchema)
  return ok(await service.create(input, user.userId, await siteNow()), 201)
}

/** PATCH /api/corrective-actions/:id */
export async function updateController(req: Request, rawId: string) {
  await requireAccess('performance')
  const id = actionIdParam.parse(rawId)
  return ok(await service.update(id, await parseJson(req, actionPatchSchema), await siteNow()))
}

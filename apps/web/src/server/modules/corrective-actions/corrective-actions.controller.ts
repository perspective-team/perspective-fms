import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { siteNow } from '../units/units.controller'
import { actionCreateSchema, actionIdParam, actionPatchSchema } from './corrective-actions.schema'
import * as service from './corrective-actions.service'

// Kunci akses `overview` (Ringkasan): yang bisa melihat pareto boleh mencatat dan menutup tindakannya.

/** GET /api/corrective-actions */
export async function listController() {
  await requireAccess('overview')
  return ok(await service.list(await siteNow()))
}

/** POST /api/corrective-actions */
export async function createController(req: Request) {
  const user = await requireAccess('overview')
  const input = await parseJson(req, actionCreateSchema)
  return ok(await service.create(input, user.userId, await siteNow()), 201)
}

/** PATCH /api/corrective-actions/:id */
export async function updateController(req: Request, rawId: string) {
  await requireAccess('overview')
  const id = actionIdParam.parse(rawId)
  return ok(await service.update(id, await parseJson(req, actionPatchSchema), await siteNow()))
}

import 'server-only'
import { canManageRoles } from '@fms/domain'
import { requireAccess } from '../../auth/guard'
import { Errors, ok, parseJson } from '../../http'
import { saveAccessSchema } from './access.schema'
import * as service from './access.service'

export async function getController() {
  await requireAccess('access')
  return ok(await service.get())
}

export async function saveController(req: Request) {
  const user = await requireAccess('access')
  if (!canManageRoles(user.role)) throw Errors.forbidden()
  return ok(await service.save(await parseJson(req, saveAccessSchema), user.userId))
}

export async function historyController() {
  await requireAccess('access')
  return ok(await service.history())
}

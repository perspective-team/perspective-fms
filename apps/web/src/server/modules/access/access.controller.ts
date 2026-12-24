import 'server-only'
import { canManageRoles } from '@fms/domain'
import { manageRolesNotice } from '@/lib/access-text'
import { requireAccess } from '../../auth/guard'
import { AppError, ok, parseJson } from '../../http'
import { saveAccessSchema } from './access.schema'
import * as service from './access.service'

export async function getController() {
  await requireAccess('access')
  return ok(await service.get())
}

export async function saveController(req: Request) {
  const user = await requireAccess('access')
  if (!canManageRoles(user.role)) throw new AppError(403, 'FORBIDDEN', manageRolesNotice())
  return ok(await service.save(await parseJson(req, saveAccessSchema), user.userId))
}

export async function historyController() {
  await requireAccess('access')
  return ok(await service.history())
}

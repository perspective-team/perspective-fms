import 'server-only'
import { canManageRoles } from '@fms/domain'
import { manageRolesNotice } from '@/lib/access-text'
import { requireAccess } from '../../auth/guard'
import { AppError, ok, parseJson } from '../../http'
import { createRoleSchema, saveAccessSchema, updateRoleSchema } from './access.schema'
import * as service from './access.service'

async function requireRoleManager() {
  const user = await requireAccess('access')
  if (!canManageRoles(user.role)) throw new AppError(403, 'FORBIDDEN', manageRolesNotice())
  return user
}

export async function getController() {
  const user = await requireAccess('access')
  return ok(await service.get(canManageRoles(user.role)))
}

export async function createRoleController(req: Request) {
  const user = await requireRoleManager()
  return ok(await service.createRole(await parseJson(req, createRoleSchema), user.userId), 201)
}

export async function updateRoleController(req: Request, id: string) {
  const user = await requireRoleManager()
  return ok(await service.updateRole(id, await parseJson(req, updateRoleSchema), user.userId))
}

export async function deleteRoleController(id: string) {
  const user = await requireRoleManager()
  return ok(await service.deleteRole(id, user.userId))
}

export async function saveController(req: Request) {
  const user = await requireRoleManager()
  return ok(await service.save(await parseJson(req, saveAccessSchema), user.userId))
}

export async function historyController() {
  await requireAccess('access')
  return ok(await service.history())
}

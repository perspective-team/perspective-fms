import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { materialCodeParam, materialCreateSchema, materialPatchSchema } from './materials.schema'
import * as service from './materials.service'

/** GET /api/materials: daftar material + payload per model + pemakaian, cukup login. */
export async function listController() {
  await requireAccess()
  return ok(await service.list())
}

export async function createController(req: Request) {
  const user = await requireAccess('master')
  return ok(await service.create(await parseJson(req, materialCreateSchema), user.userId), 201)
}

export async function updateController(req: Request, rawCode: string) {
  const user = await requireAccess('master')
  const code = materialCodeParam.parse(rawCode)
  return ok(await service.update(code, await parseJson(req, materialPatchSchema), user.userId))
}

export async function removeController(rawCode: string) {
  const user = await requireAccess('master')
  return ok(await service.remove(materialCodeParam.parse(rawCode), user.userId))
}

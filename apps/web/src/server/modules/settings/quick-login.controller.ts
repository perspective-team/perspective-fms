import 'server-only'
import { requireDeveloper } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import * as service from './quick-login.service'
import { quickLoginSchema } from './settings.schema'

export async function getController() {
  await requireDeveloper()
  return ok(await service.get())
}

export async function saveController(req: Request) {
  const user = await requireDeveloper()
  return ok(await service.save((await parseJson(req, quickLoginSchema)).enabled, user.userId))
}

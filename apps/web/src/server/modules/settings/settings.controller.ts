import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { saveSettingsSchema } from './settings.schema'
import * as service from './settings.service'

export async function getController() {
  await requireAccess('settings')
  return ok(await service.get())
}

export async function saveController(req: Request) {
  const user = await requireAccess('settings')
  return ok(await service.save(await parseJson(req, saveSettingsSchema), user.userId))
}

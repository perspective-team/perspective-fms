import 'server-only'
import { fleetLimitSchema } from '@fms/shared'
import { requireDeveloper } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import * as service from './fleet-limit.service'

export async function getController() {
  await requireDeveloper()
  return ok(await service.get())
}

export async function saveController(req: Request) {
  const user = await requireDeveloper()
  return ok(await service.save((await parseJson(req, fleetLimitSchema)).maxTrucks, user.userId))
}

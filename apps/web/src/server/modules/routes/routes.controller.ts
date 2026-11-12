import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { createRouteSchema, routeIdSchema, routeStopsSchema, sendRouteSchema } from './routes.schema'
import * as service from './routes.service'

export async function listController() {
  await requireAccess()
  return ok(await service.list())
}

export async function previewController(req: Request) {
  await requireAccess('site_editor')
  return ok(await service.preview(await parseJson(req, routeStopsSchema)))
}

export async function createController(req: Request) {
  const user = await requireAccess('site_editor')
  const body = await parseJson(req, createRouteSchema)
  return ok(await service.create(body.name, body.stops, user.userId), 201)
}

export async function removeController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.remove(routeIdSchema.parse(rawId), user.userId))
}

export async function sendController(req: Request, rawId: string) {
  const user = await requireAccess('dispatch')
  const id = routeIdSchema.parse(rawId)
  return ok(await service.send(id, await parseJson(req, sendRouteSchema), user.userId))
}

import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { fleetDraftSchema, fleetIdSchema, previewFleetSchema, updateFleetSchema } from './fleets.schema'
import * as service from './fleets.service'

export async function settingController() {
  await requireAccess('dispatch')
  return NextResponse.json(
    { data: await service.fleetSetting() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function previewController(req: Request) {
  await requireAccess('dispatch')
  return ok(await service.previewFleet(await parseJson(req, previewFleetSchema)))
}

export async function createController(req: Request) {
  const user = await requireAccess('dispatch')
  return ok(await service.createFleet(await parseJson(req, fleetDraftSchema), user.userId), 201)
}

export async function updateController(req: Request, rawId: string) {
  const user = await requireAccess('dispatch')
  const id = fleetIdSchema.parse(rawId)
  return ok(await service.updateFleet(id, await parseJson(req, updateFleetSchema), user.userId))
}

export async function deleteController(rawId: string) {
  const user = await requireAccess('dispatch')
  return ok(await service.deleteFleet(fleetIdSchema.parse(rawId), user.userId))
}

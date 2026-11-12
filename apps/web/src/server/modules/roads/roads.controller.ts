import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { requireTablet } from '../tablet/tablet.service'
import { createRoadSchema, roadIdSchema, updateRoadSchema } from './roads.schema'
import * as service from './roads.service'

/** Ruas, simpul, dan STA (peta dasar: semua role yang login). */
export async function listController() {
  await requireAccess()
  return NextResponse.json({ data: await service.roadsGeo() }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Peta tablet: cuma ruas. */
export async function tabletListController() {
  await requireTablet()
  const { segments } = await service.roadsGeo()
  return NextResponse.json({ data: { segments } }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function createController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await service.createRoad(await parseJson(req, createRoadSchema), user.userId), 201)
}

export async function updateController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(
    await service.updateRoad(roadIdSchema.parse(rawId), await parseJson(req, updateRoadSchema), user.userId),
  )
}

export async function removeController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.removeRoad(roadIdSchema.parse(rawId), user.userId))
}

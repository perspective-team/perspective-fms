import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { AppError, Errors, ok, parseJson } from '../../http'
import { requireTablet } from '../tablet/tablet.service'
import * as dxf from './dxf-import.service'
import { createStaSchema, staIdSchema, updateStaSchema } from './road-points.schema'
import * as points from './road-points.service'
import {
  createSignSchema,
  epsgSchema,
  importSchema,
  signIdSchema,
  updateSignSchema,
} from './road-signs.schema'
import * as signs from './road-signs.service'
import {
  createNodeSchema,
  createRoadSchema,
  moveNodeSchema,
  nodeIdSchema,
  roadIdSchema,
  updateRoadSchema,
} from './roads.schema'
import * as service from './roads.service'

/** Ruas, simpul, dan STA (peta dasar: semua role yang login). */
export async function listController() {
  await requireAccess()
  return NextResponse.json({ data: await service.roadsGeo() }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Peta tablet: ruas + rambu (toast rambu di depan rute). */
export async function tabletListController() {
  await requireTablet()
  const { segments, signs } = await service.roadsGeo()
  return NextResponse.json({ data: { segments, signs } }, { headers: { 'Cache-Control': 'no-store' } })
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

/** Way point digeser: simpul pindah, ruas yang menempel dan rute ikut dihitung ulang. */
export async function moveNodeController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(
    await service.moveNode(nodeIdSchema.parse(rawId), await parseJson(req, moveNodeSchema), user.userId),
  )
}

/** Way point baru di atas ruas: ruas dipecah di titik itu. */
export async function createNodeController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await service.createNode(await parseJson(req, createNodeSchema), user.userId), 201)
}

// ------------------------------------------------- STA manual

export async function staListController() {
  await requireAccess()
  return NextResponse.json({ data: await points.listSta() }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function staCreateController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await points.createSta(await parseJson(req, createStaSchema), user.userId), 201)
}

export async function staUpdateController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(
    await points.updateSta(staIdSchema.parse(rawId), await parseJson(req, updateStaSchema), user.userId),
  )
}

export async function staRemoveController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await points.removeSta(staIdSchema.parse(rawId), user.userId))
}

// ------------------------------------------------- rambu

export async function signCreateController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await signs.createSign(await parseJson(req, createSignSchema), user.userId), 201)
}

export async function signUpdateController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(
    await signs.updateSign(signIdSchema.parse(rawId), await parseJson(req, updateSignSchema), user.userId),
  )
}

/** Batas ukuran file DXF (byte). */
const DXF_MAX_BYTES = 5 * 1024 * 1024

/** Pratinjau import DXF (multipart: `file`, `epsg`). Tidak menulis apa pun. */
export async function dxfPreviewController(req: Request) {
  await requireAccess('site_editor')
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw Errors.badRequest(tr('Pilih file DXF dulu.'))
  if (file.size > DXF_MAX_BYTES) throw new AppError(413, 'DXF_TOO_BIG', tr('File lebih dari 5 MB.'))
  const epsg = epsgSchema.parse(form?.get('epsg') ?? undefined)
  return ok(await dxf.previewDxf(await file.text(), epsg))
}

export async function dxfImportController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await dxf.importDxf(await parseJson(req, importSchema), user.userId), 201)
}

export async function signRemoveController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await signs.removeSign(signIdSchema.parse(rawId), user.userId))
}

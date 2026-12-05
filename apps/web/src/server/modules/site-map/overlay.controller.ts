import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { AppError, Errors, ok, parseJson } from '../../http'
import {
  createOverlaySchema,
  MAX_OVERLAY_BYTES,
  overlayEpsgSchema,
  overlayIdSchema,
  updateOverlaySchema,
} from './overlay.schema'
import * as service from './overlay.service'

/** Ruang untuk pembatas dan field `epsg` di body multipart. */
const MULTIPART_SLACK = 1024 * 1024

export async function listController() {
  await requireAccess('site_editor')
  return NextResponse.json({ data: await service.list() }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Tolak sebelum body dibaca kalau header sudah menyebut lebih dari `max` byte. Tanpa header (chunked) atau
 * header bukan angka: lolos, penjaga kedua (ukuran file / batas isi skema) yang menangkapnya.
 */
function checkLength(req: Request, max: number) {
  if (Number(req.headers.get('content-length')) > max)
    throw new AppError(413, 'DXF_TOO_BIG', tr('File lebih dari 20 MB. Sederhanakan filenya dulu.'))
}

/** Pratinjau DXF desain (multipart: `file`, `epsg`). Tidak menulis apa pun. */
export async function previewController(req: Request) {
  await requireAccess('site_editor')
  checkLength(req, MAX_OVERLAY_BYTES + MULTIPART_SLACK)
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw Errors.badRequest(tr('Pilih file DXF dulu.'))
  if (file.size > MAX_OVERLAY_BYTES)
    throw new AppError(413, 'DXF_TOO_BIG', tr('File lebih dari 20 MB. Sederhanakan filenya dulu.'))
  const epsg = overlayEpsgSchema.parse(form?.get('epsg') ?? undefined)
  return ok(await service.preview(await file.text(), file.name, epsg))
}

export async function createController(req: Request) {
  const user = await requireAccess('site_editor')
  checkLength(req, MAX_OVERLAY_BYTES)
  return ok(await service.create(await parseJson(req, createOverlaySchema), user.userId), 201)
}

export async function updateController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor')
  const { isVisible } = await parseJson(req, updateOverlaySchema)
  return ok(await service.setVisible(overlayIdSchema.parse(rawId), isVisible, user.userId))
}

export async function removeController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.remove(overlayIdSchema.parse(rawId), user.userId))
}

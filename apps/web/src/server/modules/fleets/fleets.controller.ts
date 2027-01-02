import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { AppError, Errors, ok, parseJson } from '../../http'
import { exportFleetSetting, searchParam } from '../dispatch/dispatch-export'
import { xlsxResponse } from '../reports/excel'
import {
  fleetDraftSchema,
  fleetIdSchema,
  importFleetsSchema,
  previewFleetSchema,
  updateFleetSchema,
} from './fleets.schema'
import * as service from './fleets.service'

/** Batas ukuran file import Excel (byte). */
const IMPORT_MAX_BYTES = 2 * 1024 * 1024

/** GET template import fleet (.xlsx). */
export async function importTemplateController() {
  await requireAccess('dispatch')
  const file = await service.fleetImportTemplate()
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-import-fleet.xlsx"',
      'Cache-Control': 'no-store',
    },
  })
}

/** Pratinjau import Excel (multipart: `file`). Tidak menulis apa pun. */
export async function importPreviewController(req: Request) {
  await requireAccess('dispatch')
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw Errors.badRequest(tr('Pilih file Excel dulu.'))
  if (file.size > IMPORT_MAX_BYTES)
    throw new AppError(413, 'FLEET_IMPORT_TOO_BIG', tr('File lebih dari 2 MB.'))
  return ok(await service.previewFleetImport(await file.arrayBuffer()))
}

export async function importController(req: Request) {
  const user = await requireAccess('dispatch')
  const { items } = await parseJson(req, importFleetsSchema)
  return ok(await service.importFleets(items, user.userId), 201)
}

/** GET /api/fleets/setting. `format=xlsx&q=` = Excel tab Setting fleet sesuai kotak cari. */
export async function settingController(req: Request) {
  await requireAccess('dispatch')
  const params = new URL(req.url).searchParams
  if (params.get('format') === 'xlsx') {
    const { file, filename } = await exportFleetSetting(searchParam.parse(params.get('q') ?? ''))
    return xlsxResponse(file, filename)
  }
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

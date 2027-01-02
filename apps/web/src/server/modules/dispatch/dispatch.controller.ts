import 'server-only'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson, parseJsonOrEmpty } from '../../http'
import { xlsxResponse } from '../reports/excel'
import {
  activateFleetSchema,
  createOrderSchema,
  fleetIdSchema,
  idSchema,
  unitIdSchema,
} from './dispatch.schema'
import * as service from './dispatch.service'
import { exportBoard, searchParam } from './dispatch-export'

/** GET /api/dispatch/board. `format=xlsx&q=` = Excel tab Papan sesuai kotak cari. */
export async function boardController(req: Request) {
  await requireAccess('dispatch')
  const params = new URL(req.url).searchParams
  if (params.get('format') === 'xlsx') {
    const { file, filename } = await exportBoard(searchParam.parse(params.get('q') ?? ''))
    return xlsxResponse(file, filename)
  }
  return ok(await service.board())
}

export async function createOrderController(req: Request) {
  const user = await requireAccess('dispatch')
  return ok(await service.createOrder(await parseJson(req, createOrderSchema), user.userId), 201)
}

export async function cancelOrderController(rawId: string) {
  const user = await requireAccess('dispatch')
  return ok(await service.cancelAssign(idSchema.parse(rawId), user.userId))
}

export async function unitAssignController(rawUnitId: string) {
  await requireAccess()
  return ok(await service.unitAssign(unitIdSchema.parse(rawUnitId)))
}

export async function previewController(req: Request) {
  await requireAccess('dispatch')
  const sp = new URL(req.url).searchParams
  const to = sp.get('fleet')
  return ok(
    await service.previewMove(unitIdSchema.parse(sp.get('unit')), to ? fleetIdSchema.parse(to) : null),
  )
}

export async function decideSuggestionController(rawId: string, decision: string) {
  const user = await requireAccess('dispatch')
  const id = idSchema.parse(rawId)
  if (decision === 'approve') return ok(await service.approveSuggestion(id, user.userId))
  if (decision === 'reject') return ok(await service.rejectSuggestion(id, user.userId))
  const { Errors } = await import('../../http')
  throw Errors.notFound(tr('Aksi saran'))
}

export async function fleetActiveController(req: Request, rawId: string, action: string) {
  const user = await requireAccess('dispatch')
  const id = fleetIdSchema.parse(rawId)
  const body = action === 'activate' ? await parseJsonOrEmpty(req, activateFleetSchema) : { unitIds: [] }
  return ok(await service.setFleet(id, action === 'activate', user.userId, body.unitIds))
}

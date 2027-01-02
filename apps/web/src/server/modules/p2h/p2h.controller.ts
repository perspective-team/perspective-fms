import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { requireTablet } from '../tablet/tablet.service'
import { p2hApproveSchema, p2hIdSchema, p2hListSchema, p2hRejectSchema } from './p2h.schema'
import * as service from './p2h.service'

export async function listController(req: Request) {
  await requireAccess('p2h')
  const { date } = p2hListSchema.parse(Object.fromEntries(new URL(req.url).searchParams))
  return ok(await service.list(date))
}

export async function detailController(rawId: string) {
  await requireAccess('p2h')
  return ok(await service.detail(p2hIdSchema.parse(rawId)))
}

export async function qrController(req: Request, rawId: string) {
  await requireAccess('p2h')
  return service.qr(req, p2hIdSchema.parse(rawId))
}

export async function approveController(req: Request) {
  const user = await requireAccess('p2h')
  const { ids } = await parseJson(req, p2hApproveSchema)
  return ok(await service.approve(ids, user))
}

export async function rejectController(req: Request, rawId: string) {
  const user = await requireAccess('p2h')
  const id = p2hIdSchema.parse(rawId)
  const { reason } = await parseJson(req, p2hRejectSchema)
  return ok(await service.reject(id, reason, user))
}

/** GET /api/tablet/p2h/qr: QR P2H sesi tablet ini, 404 selama belum disetujui. */
export async function tabletQrController(req: Request) {
  return service.sessionQr(req, (await requireTablet()).sessionId)
}

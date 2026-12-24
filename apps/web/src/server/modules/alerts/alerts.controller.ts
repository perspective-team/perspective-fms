import 'server-only'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { alertActionSchema, alertIdSchema, listAlertsQuery } from './alerts.schema'
import * as service from './alerts.service'

export async function listController(req: Request) {
  const user = await requireAccess('alerts', 'live', 'safety', 'maintenance')
  const q = listAlertsQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  return ok(await service.list(q, user.baseRole))
}

export async function detailController(rawId: string) {
  const user = await requireAccess('alerts', 'live', 'safety', 'maintenance')
  return ok(await service.detail(alertIdSchema.parse(rawId), user.baseRole))
}

export async function actionController(req: Request, rawId: string, kind: string) {
  const user = await requireAccess('alerts', 'safety', 'maintenance')
  const id = alertIdSchema.parse(rawId)
  if (!['ack', 'assign', 'note', 'resolve', 'dismiss'].includes(kind)) {
    const { Errors } = await import('../../http')
    throw Errors.notFound(tr('Aksi alert'))
  }
  const body =
    req.headers.get('content-length') === '0' ? {} : await parseJson(req, alertActionSchema).catch(() => ({}))
  return ok(await service.act(id, kind as 'ack', body, user.userId, user.baseRole))
}

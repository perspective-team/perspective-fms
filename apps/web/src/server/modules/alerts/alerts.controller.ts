import 'server-only'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { ok, parseJsonOrEmpty } from '../../http'
import { xlsxResponse } from '../reports/excel'
import { alertActionSchema, alertIdSchema, alertSearch, listAlertsQuery } from './alerts.schema'
import * as service from './alerts.service'
import { exportAlerts } from './alerts-export'

/** GET /api/alerts. `format=xlsx` = semua baris sesuai filter dan `q` (kotak cari). */
export async function listController(req: Request) {
  const user = await requireAccess('alerts', 'live', 'safety', 'maintenance')
  const raw = Object.fromEntries(new URL(req.url).searchParams)
  const q = listAlertsQuery.parse(raw)
  if (raw.format === 'xlsx') {
    const { file, filename } = await exportAlerts(q, alertSearch.parse(raw.q), user.baseRole)
    return xlsxResponse(file, filename)
  }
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
  const body = await parseJsonOrEmpty(req, alertActionSchema)
  return ok(await service.act(id, kind as 'ack', body, user.userId, user.baseRole))
}

import 'server-only'
import { CHANNELS, type Role, type UiEvent } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { Errors } from '../../http'
import { redis } from '../../redis'
import { siteNow } from '../units/units.controller'
import { countOpen, getAlert, listAlerts, updateAlertStatus } from './alerts.repository'
import type { AlertAction, ListAlertsQuery } from './alerts.schema'

export async function list(q: ListAlertsQuery, role: Role) {
  const [items, open] = await Promise.all([listAlerts(q, role, await siteNow()), countOpen(role)])
  return { items, open }
}

export async function detail(id: number, role: Role) {
  const a = await getAlert(id)
  if (!a || (role !== 'admin' && !a.targetRoles.includes(role))) throw Errors.notFound('Alert')
  return a
}

type Act = 'ack' | 'assign' | 'note' | 'resolve' | 'dismiss'

const NEXT: Record<Act, Parameters<typeof updateAlertStatus>[1]> = {
  ack: 'acknowledged',
  assign: 'in_progress',
  note: null,
  resolve: 'resolved',
  dismiss: 'dismissed',
}

const ACTION_LABEL: Record<Act, string> = {
  ack: 'acknowledged',
  assign: 'assigned',
  note: 'note',
  resolve: 'resolved',
  dismiss: 'dismissed',
}

export async function act(id: number, kind: Act, input: AlertAction, userId: string, role: Role) {
  const existing = await detail(id, role)
  if ((kind === 'ack' || kind === 'assign') && ['resolved', 'dismissed'].includes(existing.status)) {
    throw Errors.conflict(tr('Alert ini sudah selesai. Buka alert lain atau tambahkan catatan saja.'))
  }
  if (kind === 'note' && !input.note)
    throw Errors.badRequest(tr('Catatan masih kosong. Tulis catatan lalu kirim lagi.'))
  if (kind === 'assign' && !input.assignee)
    throw Errors.badRequest(tr('Pilih tim atau unit yang ditugaskan.'))
  const note =
    kind === 'assign'
      ? `Ditugaskan ke ${input.assignee}${input.note ? `: ${input.note}` : ''}`
      : (input.note ?? null)
  const updated = await updateAlertStatus(id, NEXT[kind], ACTION_LABEL[kind], userId, await siteNow(), note)
  if (!updated) throw Errors.notFound('Alert')
  const ev: UiEvent = { type: 'alert_updated', data: updated }
  await redis().publish(CHANNELS.uiEvents, JSON.stringify(ev))
  return detail(id, role)
}

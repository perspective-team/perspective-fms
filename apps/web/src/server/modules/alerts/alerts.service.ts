import 'server-only'
import { isMechanicAssignee, seesAllAlerts } from '@fms/domain'
import { CHANNELS, type Role, type UiEvent } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { Errors } from '../../http'
import { redis } from '../../redis'
import { getBreakdown } from '../breakdowns/breakdowns.repository'
import * as breakdowns from '../breakdowns/breakdowns.service'
import { siteNow } from '../units/units.controller'
import { countOpen, getAlert, listAlerts, updateAlertStatus } from './alerts.repository'
import { type AlertAction, alertWindow, type ListAlertsQuery } from './alerts.schema'

export async function list(q: ListAlertsQuery, role: Role) {
  const [items, open] = await Promise.all([
    listAlerts(q, role, alertWindow(q, await siteNow())),
    countOpen(role),
  ])
  return { items, open }
}

export async function detail(id: number, role: Role) {
  const a = await getAlert(id)
  if (!a || (!seesAllAlerts(role) && !a.targetRoles.includes(role))) throw Errors.notFound('Alert')
  // alert breakdown: tahap & mekanik saat ini, supaya drawer memakai aturan papan Breakdown
  const b = a.refTable === 'breakdown' && a.refId ? await getBreakdown(a.refId) : null
  return { ...a, breakdown: b ? { status: b.status, assignedTo: b.assignedTo } : null }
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
  // Alert breakdown: terima / tugaskan / selesaikan dijalankan lewat alur breakdown (papan Breakdown,
  // tablet operator, simulator, worker), yang ikut memajukan alert ini. Tanpa ini papan Breakdown tertinggal.
  if (
    existing.refTable === 'breakdown' &&
    existing.refId &&
    (kind === 'ack' || kind === 'assign' || kind === 'resolve')
  ) {
    const done = await breakdownAction(existing.refId, kind, input, userId)
    if (done) return detail(id, role)
  }
  // kirim ulang (respons hilang, ketuk dua kali) = jawaban sama, resolved_by tidak ditimpa
  if (
    (kind === 'resolve' && existing.status === 'resolved') ||
    (kind === 'dismiss' && existing.status === 'dismissed')
  )
    return existing
  const note =
    kind === 'assign'
      ? `Ditugaskan ke ${input.assignee}${input.note ? `: ${input.note}` : ''}`
      : (input.note ?? null)
  const updated = await updateAlertStatus(id, NEXT[kind], ACTION_LABEL[kind], userId, await siteNow(), note)
  // diselesaikan orang lain sejak dibaca (alert ada, `detail` di atas sudah memastikan)
  if (!updated)
    throw Errors.conflict(tr('Alert ini sudah selesai. Buka alert lain atau tambahkan catatan saja.'))
  const ev: UiEvent = { type: 'alert_updated', data: updated }
  await redis().publish(CHANNELS.uiEvents, JSON.stringify(ev))
  return detail(id, role)
}

/**
 * Jalankan aksi alert sebagai aksi breakdown. false = breakdown sudah lewat tahap itu (atau sudah selesai),
 * jadi cukup alert-nya yang diperbarui. Tugaskan selalu lewat breakdown (atau ditolak), tidak pernah cuma catatan.
 */
async function breakdownAction(
  breakdownId: number,
  kind: 'ack' | 'assign' | 'resolve',
  input: AlertAction,
  userId: string,
): Promise<boolean> {
  const b = await getBreakdown(breakdownId)
  if (!b || b.status === 'resolved') {
    if (kind === 'assign')
      throw Errors.conflict(tr('Breakdown ini sudah selesai. Mekanik tidak perlu ditugaskan.'))
    return false
  }
  if (kind === 'assign') {
    // alert breakdown cuma ditugaskan ke mekanik, lewat aturan tahap yang sama dengan papan Breakdown
    // (tugaskan/ganti mekanik sebelum perbaikan mulai); breakdowns.update menolak tahap yang salah.
    if (!isMechanicAssignee(input.assignee ?? ''))
      throw Errors.badRequest(
        tr('Alert breakdown hanya bisa ditugaskan ke mekanik. Pilih mekanik dari daftar.'),
      )
    if (b.status === 'reported')
      throw Errors.conflict(tr('Terima laporan breakdown dulu, lalu tugaskan mekanik.'))
    await breakdowns.update(breakdownId, { action: 'dispatch', assignee: input.assignee ?? '' }, userId)
    return true
  }
  const order = ['reported', 'acknowledged', 'mechanic_dispatched', 'in_repair', 'resolved']
  const target = kind === 'ack' ? 'acknowledged' : 'resolved'
  if (order.indexOf(b.status) >= order.indexOf(target)) return false
  await breakdowns.update(
    breakdownId,
    kind === 'ack' ? { action: 'acknowledge' } : { action: 'resolve', note: input.note },
    userId,
  )
  return true
}

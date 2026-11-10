import 'server-only'
import { acknowledgeAssignment } from '@fms/db'
import { db } from '../../db'
import { publishUi } from '../../ops'
import { sessionInfo } from './tablet.repository'

/** Penugasan unit berubah atau diterima: papan Dispatch dan tablet unit itu ambil ulang. */
export async function notifyAssignmentChanged(unitId: string): Promise<void> {
  await publishUi({ type: 'order_updated', data: { kind: 'assignment', unitId } }, unitId)
}

/**
 * Catat penugasan fleet unit diterima operator sesi ini (idempoten per sesi, lihat `acknowledgeAssignment`).
 * Kembalikan jam terima yang berlaku, null kalau unit tidak punya penugasan fleet atau sesinya tidak ada.
 */
export async function recordAssignmentAck(p: {
  unitId: string
  operatorId: string
  sessionId: number
  at: Date
}): Promise<Date | null> {
  const sess = await sessionInfo(p.sessionId)
  if (!sess) return null
  const ack = await acknowledgeAssignment(db(), {
    unitId: p.unitId,
    operatorId: p.operatorId,
    at: p.at,
    sessionLoginAt: sess.loginAt,
  })
  if (ack) await notifyAssignmentChanged(p.unitId)
  return ack
}

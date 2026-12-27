import 'server-only'
import { NO_OPERATOR_REASON } from '@fms/domain'
import type { UnitStatus } from '@fms/shared'
import { publishOps, publishUi, sendSim } from '../../ops'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { notifyAssignmentChanged } from './tablet-assignment'

/** Alasan Standby untuk unit yang ditinggal operator: "Tidak ada operator" (sumbernya `@fms/domain`). */
export { NO_OPERATOR_REASON }

/** Ubah status unit dari tablet: catat event ke worker, lalu minta simulator mengikuti. Tanpa validasi. */
export async function publishTabletStatus(p: {
  unitId: string
  actor: string
  at: Date
  status: UnitStatus
  reasonCode: string | null
  /** kiriman tertunda (`/api/tablet/sync`): worker membuangnya kalau control room sudah mengubah status sesudah `at` */
  queued?: boolean
}): Promise<void> {
  await publishOps({
    type: 'status_set',
    ts: p.at.toISOString(),
    actor: p.actor,
    unitId: p.unitId,
    status: p.status,
    reasonCode: p.reasonCode,
    source: 'tablet',
    ...(p.queued ? { queued: true } : {}),
  })
  await sendSim({ cmd: 'set_status', unitId: p.unitId, status: p.status, reasonCode: p.reasonCode })
}

/**
 * Unit ditinggal tanpa operator (sesi ditutup tapi unit tidak dipegang tablet lain): worker berhenti memakai
 * operator sesi dulu, baru Standby S07 (kecuali unit sedang breakdown) dan simulator menahan unit. Urutan ini
 * penting: baris Standby S07 dibuka worker saat `status_set` diproses, jadi operator harus sudah dilepas supaya
 * masa parkir tidak tercatat atas nama operator yang menekan Shift selesai.
 */
export async function holdUnit(p: { unitId: string; actor: string; at: Date }): Promise<void> {
  await publishOps({
    type: 'operator_session',
    ts: p.at.toISOString(),
    actor: p.actor,
    unitId: p.unitId,
    operatorId: null,
    sessionId: null,
    hold: true,
  })
  await sendSim({ cmd: 'tablet', unitId: p.unitId, attached: false, hold: true })
  if (!(await openBreakdownForUnit(p.unitId))) {
    await publishTabletStatus({
      unitId: p.unitId,
      actor: p.actor,
      at: p.at,
      status: 'standby',
      reasonCode: NO_OPERATOR_REASON,
    })
  }
  // sesi ditutup: lencana papan Dispatch dan kartu alat muat (nama operator) ikut berubah
  await notifyAssignmentChanged(p.unitId)
  await notifyOperatorChanged({ unitId: p.unitId, at: p.at })
}

/** Control room (Kehadiran, detail unit, kartu Dispatch) diberi tahu operator yang login di unit berubah. */
export async function notifyOperatorChanged(p: {
  unitId: string
  at: Date
  operatorId?: string | null
  operatorName?: string | null
  sessionId?: number | null
}): Promise<void> {
  await publishUi({
    type: 'operator_changed',
    data: {
      unitId: p.unitId,
      operatorId: p.operatorId ?? null,
      operatorName: p.operatorName ?? null,
      sessionId: p.sessionId ?? null,
      at: p.at.toISOString(),
    },
  })
}

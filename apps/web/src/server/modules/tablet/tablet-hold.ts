import 'server-only'
import type { UnitStatus } from '@fms/shared'
import { publishOps, sendSim } from '../../ops'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'

/** Alasan Standby untuk unit yang ditinggal operator: "Tidak ada operator". */
export const NO_OPERATOR_REASON = 'S07'

/** Ubah status unit dari tablet: catat event ke worker, lalu minta simulator mengikuti. Tanpa validasi. */
export async function publishTabletStatus(p: {
  unitId: string
  actor: string
  at: Date
  status: UnitStatus
  reasonCode: string | null
}): Promise<void> {
  await publishOps({
    type: 'status_set',
    ts: p.at.toISOString(),
    actor: p.actor,
    unitId: p.unitId,
    status: p.status,
    reasonCode: p.reasonCode,
    source: 'tablet',
  })
  await sendSim({ cmd: 'set_status', unitId: p.unitId, status: p.status, reasonCode: p.reasonCode })
}

/**
 * Unit ditinggal tanpa operator (sesi ditutup tapi unit tidak dipegang tablet lain): Standby S07 kecuali
 * unit sedang breakdown, lalu worker berhenti memakai operator sesi dan simulator menahan unit.
 */
export async function holdUnit(p: { unitId: string; actor: string; at: Date }): Promise<void> {
  if (!(await openBreakdownForUnit(p.unitId))) {
    await publishTabletStatus({
      unitId: p.unitId,
      actor: p.actor,
      at: p.at,
      status: 'standby',
      reasonCode: NO_OPERATOR_REASON,
    })
  }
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
}

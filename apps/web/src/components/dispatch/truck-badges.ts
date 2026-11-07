import { READY_REASON } from '@fms/domain'
import type { UnitStatus } from '@fms/shared'

export type TruckBadge = 'ready' | 'unacknowledged'

/**
 * Lencana kartu truk di papan Dispatch, cuma untuk truk yang dipegang operator tablet (sesi terbuka):
 * Siap = Standby S06 "Menunggu perintah"; Belum diterima = punya fleet tapi penugasannya belum diakui sesi ini.
 */
export function truckBadges(p: {
  session: { acknowledged: boolean } | null
  fleetId: string | null
  st: UnitStatus
  rs: string | null | undefined
}): TruckBadge[] {
  if (!p.session) return []
  const out: TruckBadge[] = []
  if (p.st === 'standby' && p.rs === READY_REASON) out.push('ready')
  if (p.fleetId && !p.session.acknowledged) out.push('unacknowledged')
  return out
}

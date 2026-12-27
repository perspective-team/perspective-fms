import { fmtDateShort, fmtTimeSec, isReadyState, siteDate } from '@fms/domain'
import type { TabletAssignment, UnitStatus } from '@fms/shared'
import { tr } from '@/lib/i18n'

/**
 * Kartu besar Arahan penugasan tampil saat operator siap (Standby S04/S06), tidak ada perintah yang harus diakui
 * (kartu perintah yang tampil), dan Mulai kerja belum baru saja ditekan (kartu langsung mengecil).
 */
export function showAssignmentCard(p: {
  st: UnitStatus | undefined
  rs: string | null | undefined
  pendingOrders: number
  startedLocally: boolean
}): boolean {
  return isReadyState(p) && p.pendingOrders === 0 && !p.startedLocally
}

/** Identitas penugasan: berubah = penugasan baru. */
export function assignmentKey(a: TabletAssignment): string {
  return `${a.kind}|${a.fleetId ?? ''}|${a.task ?? ''}`
}

/** Judul toast saat penugasan berubah, null kalau tidak perlu toast (pertama kali dimuat atau isi sama). */
export function assignmentToast(prev: TabletAssignment | undefined, next: TabletAssignment): string | null {
  if (!prev || assignmentKey(prev) === assignmentKey(next)) return null
  if (next.kind === 'none') {
    return prev.kind === 'none' ? null : tr('Penugasan selesai. Tunggu penugasan berikutnya.')
  }
  return tr('Penugasan baru: {0}', next.fleetName ?? next.task ?? '')
}

/** "Rina, 10.12.00" (hari yang sama), "Rina, 7 Nov 10.12.00" (hari lain), atau "Penugasan awal shift". */
export function assignedByText(
  a: Pick<TabletAssignment, 'assignedBy' | 'assignedAt'>,
  now: string | Date,
): string {
  if (!a.assignedBy || !a.assignedAt) return tr('Penugasan awal shift')
  const at = new Date(a.assignedAt)
  const sameDay = siteDate(at) === siteDate(new Date(now))
  const when = sameDay ? fmtTimeSec(at) : `${fmtDateShort(at)} ${fmtTimeSec(at)}`
  return `${a.assignedBy.name}, ${when}`
}

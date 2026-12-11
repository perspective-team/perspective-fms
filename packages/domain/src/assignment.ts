/**
 * Aturan penugasan dan status siap untuk tablet (murni, tanpa IO).
 * Spec: docs/superpowers/specs/2026-11-07-arahan-penugasan-design.md.
 */
import { type AssignmentKind, isHauler, type OrderKind, type UnitStatus } from '@fms/shared'
import { dist, type XY } from './geo'

/** Standby "Ganti shift": login tablet, P2H belum dikirim. */
export const SHIFT_CHANGE_REASON = 'S04'
/** Standby "Menunggu perintah": P2H lolos atau perbaikan selesai, operator siap. */
export const READY_REASON = 'S06'
/** Standby "Tidak ada operator": unit ditinggal operator. */
export const NO_OPERATOR_REASON = 'S07'
/** Standby "Standby due to Ready": unit siap (perbaikan selesai) tapi belum ada operator yang login lagi. */
export const READY_NO_OPERATOR_REASON = 'S14'
/** Unit dianggap tiba di tujuan perintah kalau sedekat ini (meter) ... */
export const ARRIVAL_RADIUS_M = 30
/** ... dan sepelan ini (km/jam). */
export const ARRIVAL_MAX_KMH = 5

const SUPPORT_TASKS: Record<string, string> = {
  road_maintenance: 'Perawatan jalan',
  disposal_timur: 'Dozing disposal timur',
  disposal_barat: 'Dozing disposal barat',
  dust_control: 'Penyiraman debu',
  field_refuel: 'Isi BBM lapangan',
}

/** Label tugas unit support dari `unit.role` (`support:<tugas>`), null kalau bukan unit support. */
export function supportTaskLabel(role: string | null): string | null {
  if (!role?.startsWith('support:')) return null
  const key = role.slice('support:'.length)
  const known = SUPPORT_TASKS[key]
  if (known) return known
  const text = key.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Jenis penugasan yang tampil di kartu Arahan penugasan. */
export function assignmentKind(p: {
  cls: string
  role: string | null
  truckFleetId: string | null
  loaderFleetActive: boolean | null
}): AssignmentKind {
  if (p.role?.startsWith('support:')) return 'support'
  if (p.role === 'loader') return p.loaderFleetActive === true ? 'loader' : 'none'
  if (isHauler(p.cls) && !p.role) return p.truckFleetId ? 'fleet' : 'none'
  return 'none'
}

type StatusPair = { status: UnitStatus; reasonCode: string | null }

/** Status unit saat operator menerima perintah dispatcher di tablet; null = status tidak diubah. */
export function statusOnAck(
  kind: OrderKind,
  p: { fleetId: string | null; reasonCode?: string | null },
): StatusPair | null {
  switch (kind) {
    case 'assign_fleet':
    case 'load_now':
      return p.fleetId ? { status: 'operating', reasonCode: null } : null
    case 'follow_route':
    case 'go_to':
    case 'resume':
      return { status: 'operating', reasonCode: null }
    case 'standby':
      return { status: 'standby', reasonCode: p.reasonCode ?? READY_REASON }
    default:
      return null
  }
}

/**
 * Status setelah breakdown selesai. Sesi tablet ditutup web saat perbaikan selesai (operator login lagi + P2H),
 * jadi unit bertablet sampai di sini sebagai unit ditahan: Standby due to Ready (S14) sampai operator login.
 * Sesi tablet yang masih terbuka (jalur lama): menunggu Mulai kerja. Unit simulasi: langsung Operasi.
 */
export function statusAfterRepair(p: { tabletSession: boolean; noOperator: boolean }): StatusPair {
  if (p.tabletSession) return { status: 'standby', reasonCode: READY_REASON }
  if (p.noOperator) return { status: 'standby', reasonCode: READY_NO_OPERATOR_REASON }
  return { status: 'operating', reasonCode: null }
}

/** Unit tiba di tujuan perintah `go_to`/`follow_route`. */
export function arrivedAt(p: { pos: XY; target: XY; spdKmh: number }): boolean {
  return dist(p.pos, p.target) <= ARRIVAL_RADIUS_M && p.spdKmh <= ARRIVAL_MAX_KMH
}

/** Penugasan dihitung "diterima" per sesi: jam terima tidak lebih awal dari login sesi ini. */
export function assignmentAcknowledged(p: { acknowledgedAt: Date | null; loginAt: Date }): boolean {
  return p.acknowledgedAt !== null && p.acknowledgedAt.getTime() >= p.loginAt.getTime()
}

/** Unit siap kerja: Standby karena ganti shift (S04) atau menunggu perintah (S06). */
export function isReadyState(p: {
  st: UnitStatus | null | undefined
  rs: string | null | undefined
}): boolean {
  return p.st === 'standby' && (p.rs === SHIFT_CHANGE_REASON || p.rs === READY_REASON)
}

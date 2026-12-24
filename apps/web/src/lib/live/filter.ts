import { canAccess, seesAllAlerts } from '@fms/domain'
import type { AccessKey, AccessMap, AlertLite, Role, UiEvent } from '@fms/shared'

/** Alert hanya dikirim ke role yang dituju (admin, admin pusat, dan developer melihat semua). */
export function alertVisibleTo(a: Pick<AlertLite, 'targetRoles'>, role: Role): boolean {
  return seesAllAlerts(role) || a.targetRoles.includes(role)
}

/**
 * Event yang cuma boleh sampai ke role dengan salah satu kunci menu ini. Event lain (posisi, jam, KPI,
 * breakdown, site_changed) ke semua role. `operator_changed` juga ke Peta Live: panel unit menampilkan operator.
 */
const NEEDS: Partial<Record<UiEvent['type'], AccessKey[]>> = {
  message: ['chat'],
  order: ['dispatch'],
  order_updated: ['dispatch'],
  suggestion: ['dispatch'],
  operator_changed: ['live', 'attendance', 'dispatch'],
  shift_ended: ['live', 'attendance', 'dispatch'],
}

/** Saring event per role (hak akses dari `access`) sebelum dikirim lewat SSE control room. */
export function filterForRole(ev: UiEvent, role: Role, access: AccessMap): boolean {
  if (ev.type === 'alert' || ev.type === 'alert_updated') return alertVisibleTo(ev.data, role)
  const keys = NEEDS[ev.type]
  return !keys || keys.some((k) => canAccess(access, role, k))
}

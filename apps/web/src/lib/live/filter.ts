import { canAccess, seesAllAlerts } from '@fms/domain'
import type { AccessKey, AccessMap, AlertLite, BuiltinRole, RoleId, UiEvent } from '@fms/shared'

/** Alert hanya dikirim ke role dasar yang dituju (admin, admin pusat, developer, dan owner melihat semua). */
export function alertVisibleTo(a: Pick<AlertLite, 'targetRoles'>, baseRole: BuiltinRole): boolean {
  return seesAllAlerts(baseRole) || a.targetRoles.includes(baseRole)
}

/**
 * Event yang cuma boleh sampai ke role dengan salah satu kunci menu ini. Event lain (posisi, jam, KPI,
 * breakdown, site_changed) ke semua role. `operator_changed` juga ke Site Monitor: panel unit menampilkan operator.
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
export function filterForRole(
  ev: UiEvent,
  who: { role: RoleId; baseRole: BuiltinRole },
  access: AccessMap,
): boolean {
  // role sudah dihapus: cuma kabar hak akses berubah, supaya browser memuat ulang
  if (!access[who.role]) return ev.type === 'site_changed'
  if (ev.type === 'alert' || ev.type === 'alert_updated') return alertVisibleTo(ev.data, who.baseRole)
  const keys = NEEDS[ev.type]
  return !keys || keys.some((k) => canAccess(access, who.role, k))
}

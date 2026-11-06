import { seesAllAlerts } from '@fms/domain'
import type { AlertLite, Role, UiEvent } from '@fms/shared'

/** Alert hanya dikirim ke role yang dituju (admin dan developer melihat semua). */
export function alertVisibleTo(a: Pick<AlertLite, 'targetRoles'>, role: Role): boolean {
  return seesAllAlerts(role) || a.targetRoles.includes(role)
}

/** Saring event per role sebelum dikirim lewat SSE control room. */
export function filterForRole(ev: UiEvent, role: Role): boolean {
  if (ev.type === 'alert' || ev.type === 'alert_updated') return alertVisibleTo(ev.data, role)
  return true
}

import 'server-only'
import { type AlertLite, KEYS, type KpiShift, type Role, type UiEvent, type UnitLive } from '@fms/shared'
import { redis } from '../../redis'

/** Snapshot awal untuk klien yang baru tersambung. */
export async function initialSnapshot(): Promise<{
  units: UnitLive[]
  kpi: KpiShift | null
  clock: UiEvent | null
}> {
  const r = redis()
  const [units, kpi, clock] = await Promise.all([
    r.get(KEYS.liveSnapshot),
    r.get(KEYS.liveKpiShift),
    r.hgetall(KEYS.simClock),
  ])
  return {
    units: units ? (JSON.parse(units) as UnitLive[]) : [],
    kpi: kpi ? (JSON.parse(kpi) as KpiShift) : null,
    clock: clock?.simTime
      ? {
          type: 'clock',
          data: { simTime: clock.simTime, speed: Number(clock.speed ?? 1), paused: clock.paused === '1' },
        }
      : null,
  }
}

/** Alert hanya dikirim ke role yang dituju (admin melihat semua). */
export function alertVisibleTo(a: AlertLite, role: Role): boolean {
  return role === 'admin' || a.targetRoles.includes(role)
}

/** Saring event per role sebelum dikirim lewat SSE. */
export function filterForRole(ev: UiEvent, role: Role): boolean {
  if (ev.type === 'alert' || ev.type === 'alert_updated') return alertVisibleTo(ev.data, role)
  return true
}

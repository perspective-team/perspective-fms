import 'server-only'
import { KEYS, type KpiShift, type UiEvent, type UnitLive } from '@fms/shared'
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

export { alertVisibleTo, filterForRole } from '@/lib/live/filter'

import 'server-only'
import { isRain, rainSeconds, shiftAt } from '@fms/domain'
import type { WeatherCondition } from '@fms/shared'
import { publishOps, sendSim } from '../../ops'
import { siteNow } from '../units/units.controller'
import { spans } from './weather.repository'

/**
 * Catat cuaca: worker menutup catatan lama dan membuka yang baru di weather_log (evt:ops), simulator meniru
 * operator yang berhenti saat hujan (cmd:sim). Menu cuaca topbar, Demo Panel, dan SCN-04 memakai fungsi ini.
 */
export async function setWeather(condition: WeatherCondition, actor: string) {
  const at = await siteNow()
  await sendSim({ cmd: 'weather', condition })
  await publishOps({ type: 'weather_changed', ts: at.toISOString(), actor, condition })
  return { condition, since: at.toISOString() }
}

/** Cuaca sekarang + sejak kapan, jam hujan shift berjalan, dan daftar hujan shift ini. */
export async function state() {
  const now = await siteNow()
  const shift = shiftAt(now)
  const list = await spans(shift.start, now)
  const current = list.findLast((s) => s.endedAt === null) ?? null
  return {
    condition: current?.condition ?? 'cerah',
    since: current?.startedAt.toISOString() ?? null,
    shiftStart: shift.start.toISOString(),
    now: now.toISOString(),
    rainS: Math.round(rainSeconds(list, shift.start, now)),
    rains: list
      .filter((s) => isRain(s.condition))
      .map((s) => ({
        condition: s.condition,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
      })),
  }
}

import {
  currentShiftSchedule,
  fmtDate,
  plusDays,
  productionDayIn,
  type ShiftSchedule,
  shiftAtIn,
} from '@fms/domain'
import { z } from 'zod'
import { tr } from '@/lib/i18n'
import { UNIT_PERIODS, type UnitPeriod } from '@/lib/units'
import { resolvePeriod } from '../reports/period'

export const unitPeriodQuery = z.object({ period: z.enum(UNIT_PERIODS).default('shift') })

export type UnitRange = { key: UnitPeriod; from: Date; to: Date; label: string }

/** Periode detail unit dalam hari produksi. Kemarin = hari produksi sebelumnya, penuh. */
export function resolveUnitPeriod(
  key: UnitPeriod,
  now: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): UnitRange {
  if (key !== 'yesterday') {
    const { from, to, label } = resolvePeriod({ period: key }, now, schedule)
    return { key, from, to, label }
  }
  const day = productionDayIn(schedule, plusDays(shiftAtIn(schedule, now).shiftDate, -1))
  return { key, from: day.start, to: day.end, label: tr('Kemarin, {0}', fmtDate(day.start)) }
}

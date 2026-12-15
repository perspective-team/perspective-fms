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
import { type PeriodPreset, periodQuery, resolvePeriod } from '../reports/period'

/**
 * Periode detail unit: sama dengan laporan (`periodQuery`: shift, today, custom fromAt/toAt, plus 7d/30d/mtd).
 * `yesterday` tetap diterima untuk tautan lama; tombol Kemarin sekarang jalan pintas ke rentang custom.
 */
export const unitPeriodQuery = z.union([z.object({ period: z.literal('yesterday') }), periodQuery])
export type UnitPeriodQuery = z.infer<typeof unitPeriodQuery>

/** Baca periode dari URL. Tanpa `period` = Shift ini. */
export function parseUnitPeriod(sp: URLSearchParams): UnitPeriodQuery {
  return unitPeriodQuery.parse({ ...Object.fromEntries(sp), period: sp.get('period') ?? 'shift' })
}

export type UnitRange = { key: PeriodPreset | 'yesterday'; from: Date; to: Date; label: string }

/** Periode detail unit dalam hari produksi. Kemarin = hari produksi sebelumnya, penuh. */
export function resolveUnitPeriod(
  q: UnitPeriodQuery,
  now: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): UnitRange {
  if (q.period !== 'yesterday') {
    const { preset, from, to, label } = resolvePeriod(q, now, schedule)
    return { key: preset, from, to, label }
  }
  const day = productionDayIn(schedule, plusDays(shiftAtIn(schedule, now).shiftDate, -1))
  return { key: 'yesterday', from: day.start, to: day.end, label: tr('Kemarin, {0}', fmtDate(day.start)) }
}

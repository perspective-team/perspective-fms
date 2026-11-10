import {
  currentShiftSchedule,
  fmtDate,
  plusDays,
  productionDayIn,
  type ShiftSchedule,
  shiftAtIn,
  shiftByDateIn,
  siteDate,
} from '@fms/domain'
import { z } from 'zod'
import { tr, trData } from '@/lib/i18n'

export const PERIOD_PRESETS = ['shift', 'today', '7d', '30d', 'mtd', 'custom'] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

export const periodQuery = z.object({
  period: z.enum(PERIOD_PRESETS).default('today'),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
})

export type Period = { preset: PeriodPreset; from: Date; to: Date; label: string }

/**
 * Periode laporan dalam hari produksi tambang: satu hari = mulai Shift Siang sampai mulai Shift Siang
 * berikutnya menurut jadwal shift (bisa 23/25 jam di hari transisi perubahan jam shift).
 * Semua query laporan & ringkasan memakai batas yang sama (dump_end_at / started_at di [from, to)).
 */
export function resolvePeriod(
  q: z.infer<typeof periodQuery>,
  now: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): Period {
  const cur = shiftAtIn(schedule, now)
  // hari produksi berjalan = tanggal shift berjalan (shift malam ikut tanggal mulainya)
  const prodDate = cur.shiftDate
  const dayStart = productionDayIn(schedule, prodDate).start
  switch (q.period) {
    case 'shift':
      return {
        preset: 'shift',
        from: cur.start,
        to: now,
        label: `${trData(cur.name)}, ${fmtDate(cur.start)}`,
      }
    case 'today':
      return { preset: 'today', from: dayStart, to: now, label: tr('Hari ini, {0}', fmtDate(dayStart)) }
    case '7d':
      return {
        preset: '7d',
        from: productionDayIn(schedule, plusDays(prodDate, -6)).start,
        to: now,
        label: tr('7 hari terakhir'),
      }
    case '30d':
      return {
        preset: '30d',
        from: productionDayIn(schedule, plusDays(prodDate, -29)).start,
        to: now,
        label: tr('30 hari terakhir'),
      }
    case 'mtd': {
      const first = `${prodDate.slice(0, 8)}01`
      return {
        preset: 'mtd',
        from: shiftByDateIn(schedule, first, 'DS').start,
        to: now,
        label: tr('Bulan ini (MTD)'),
      }
    }
    case 'custom': {
      const f = q.from ?? siteDate(now)
      const t = q.to ?? f
      const from = productionDayIn(schedule, f).start
      const last = productionDayIn(schedule, t)
      const to = new Date(Math.min(now.getTime(), last.end.getTime()))
      return {
        preset: 'custom',
        from,
        to,
        label: f === t ? fmtDate(from) : tr('{0} sampai {1}', fmtDate(from), fmtDate(last.start)),
      }
    }
  }
}

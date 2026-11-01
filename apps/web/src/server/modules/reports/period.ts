import { fmtDate, shiftAt, shiftByDate, siteDate } from '@fms/domain'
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

const DAY = 86_400_000

/**
 * Periode laporan dalam hari produksi tambang: satu hari = shift siang 06.00 sampai shift malam selesai 06.00 besok.
 * Semua query laporan & ringkasan memakai batas yang sama (dump_end_at / started_at di [from, to)).
 */
export function resolvePeriod(q: z.infer<typeof periodQuery>, now: Date): Period {
  const cur = shiftAt(now)
  // hari produksi berjalan = tanggal shift berjalan (shift malam ikut tanggal mulainya)
  const prodDate = cur.shiftDate
  const dayStart = shiftByDate(prodDate, 'DS').start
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
        from: new Date(dayStart.getTime() - 6 * DAY),
        to: now,
        label: tr('7 hari terakhir'),
      }
    case '30d':
      return {
        preset: '30d',
        from: new Date(dayStart.getTime() - 29 * DAY),
        to: now,
        label: tr('30 hari terakhir'),
      }
    case 'mtd': {
      const first = `${prodDate.slice(0, 8)}01`
      return { preset: 'mtd', from: shiftByDate(first, 'DS').start, to: now, label: tr('Bulan ini (MTD)') }
    }
    case 'custom': {
      const f = q.from ?? siteDate(now)
      const t = q.to ?? f
      const from = shiftByDate(f, 'DS').start
      const to = new Date(Math.min(now.getTime(), shiftByDate(t, 'DS').start.getTime() + DAY))
      return {
        preset: 'custom',
        from,
        to,
        label:
          f === t ? fmtDate(from) : tr('{0} sampai {1}', fmtDate(from), fmtDate(shiftByDate(t, 'DS').start)),
      }
    }
  }
}

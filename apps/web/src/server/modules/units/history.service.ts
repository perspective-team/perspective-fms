import 'server-only'
import { siteDate, siteTimeZone, startOfSiteDay, timelineByDay } from '@fms/domain'
import { Errors } from '../../http'
import {
  breakdownHistory,
  operatorsInWindow,
  ritasePerDay,
  stateIslands,
  stateTotals,
} from './history.repository'
import { unitExists } from './units.repository'

const DAY_MS = 86_400_000
/** Rentang lebih pendek dari ini diserap ke tetangganya di bar harian (5 mnt kira-kira 3 px di bar 900 px). */
const BAR_MIN_MS = 5 * 60_000
/** Kejadian non-operasi minimal sepanjang ini masuk daftar kejadian. */
const EVENT_MIN_S = 5 * 60
const EVENT_LIMIT = 150

/** Batas baris bar harian: rentang 92 hari (`MAX_CUSTOM_DAYS`) bisa menyentuh 93 hari kalender. */
const MAX_DAY_ROWS = 93

/** Awal hari kalender site yang disentuh [from, to): minimal satu baris, paling banyak MAX_DAY_ROWS (terbaru). */
export function historyDayStarts(from: Date, to: Date): number[] {
  const first = startOfSiteDay(from).getTime()
  const last = startOfSiteDay(new Date(Math.max(from.getTime(), to.getTime() - 1))).getTime()
  const n = Math.min(Math.round((last - first) / DAY_MS) + 1, MAX_DAY_ROWS)
  return Array.from({ length: n }, (_, i) => last - (n - 1 - i) * DAY_MS)
}

/**
 * Riwayat unit untuk periode [from, to) (periode halaman detail unit). Total, kejadian, breakdown, dan operator
 * dihitung persis di rentang itu (`limit` = baris terbaru per daftar, kosong = batas layar); bar status per hari kalender site yang disentuh rentang.
 */
export async function getUnitHistory(id: string, from: Date, to: Date, limit?: number) {
  if (!(await unitExists(id))) throw Errors.notFound(`Unit ${id}`)
  const dayStarts = historyDayStarts(from, to)

  const [islands, totals, breakdowns, ritase, operators] = await Promise.all([
    stateIslands(id, from, to),
    stateTotals(id, from, to),
    breakdownHistory(id, from, to, limit),
    ritasePerDay(id, from, to, siteTimeZone()),
    operatorsInWindow(id, from, to),
  ])

  const bars = timelineByDay(
    islands.map((s) => ({ status: s.status, from: s.startedAt.getTime(), to: s.endedAt.getTime() })),
    dayStarts,
    BAR_MIN_MS,
  )
  const ritaseByDay = new Map(ritase.map((r) => [r.day, r.ritase]))
  const iso = (t: number) => new Date(t).toISOString()

  return {
    unitId: id,
    from: from.toISOString(),
    to: to.toISOString(),
    days: dayStarts.map((start, i) => {
      const date = siteDate(new Date(start))
      return {
        date,
        start: iso(start),
        /** bagian hari yang masuk periode: [begin, end) */
        begin: iso(Math.max(start, from.getTime())),
        end: iso(Math.min(start + DAY_MS, to.getTime())),
        ritase: ritaseByDay.get(date) ?? 0,
        segments: (bars[i] ?? []).map((s) => ({ status: s.status, from: iso(s.from), to: iso(s.to) })),
      }
    }),
    totals,
    events: islands
      .filter(
        (s) =>
          s.status !== 'operating' && (s.endedAt.getTime() - s.startedAt.getTime()) / 1000 >= EVENT_MIN_S,
      )
      .reverse()
      .slice(0, limit ?? EVENT_LIMIT)
      .map((s) => ({
        status: s.status,
        reasonCode: s.reasonCode,
        reasonName: s.reasonName,
        operatorName: s.operatorName,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt.toISOString(),
        seconds: Math.round((s.endedAt.getTime() - s.startedAt.getTime()) / 1000),
        ongoing: s.endedAt.getTime() >= to.getTime(),
      })),
    breakdowns: breakdowns.map((b) => ({
      ...b,
      reportedAt: b.reportedAt.toISOString(),
      resolvedAt: b.resolvedAt?.toISOString() ?? null,
      seconds: Math.round(((b.resolvedAt ?? to).getTime() - b.reportedAt.getTime()) / 1000),
    })),
    operators: operators.map((o) => ({ ...o, lastLoginAt: o.lastLoginAt.toISOString() })),
  }
}

export type UnitHistory = Awaited<ReturnType<typeof getUnitHistory>>

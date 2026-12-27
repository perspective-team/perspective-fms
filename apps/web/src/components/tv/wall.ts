import { TV_FRESH_S, type TvAlert, type TvSite } from '@fms/shared'
import { tr } from '@/lib/i18n'

const SHOWN_ALERTS = 3

/** Jam di pojok kanan atas cuma benar kalau semua site punya zona waktu, shift, dan jam yang sama. */
export function sharedClock(sites: TvSite[]): TvSite['live'] {
  const live = sites.flatMap((s) => (s.live ? [s.live] : []))
  const [first] = live
  const same = live.every(
    (l) =>
      l.tz === first?.tz &&
      l.shiftName === first.shiftName &&
      Math.abs(Date.parse(l.now) - Date.parse(first.now)) < 90_000,
  )
  return first && same ? first : null
}

type Row = Omit<TvAlert, 'id' | 'ageS'> & { key: string; site: string; ageS: number | null }

/** Tiga alert terpenting dari semua site: yang baru masuk, lalu kritis, lalu yang terbaru. Site terputus ikut dihitung. */
export function topAlerts(sites: TvSite[]): Row[] {
  const rows = sites.flatMap((s): Row[] => [
    ...(s.state === 'stale' || s.state === 'unavailable'
      ? [
          {
            key: `${s.id}:offline`,
            site: s.name,
            severity: 'critical' as const,
            title: tr('Data terputus'),
            location: null,
            ageS: s.ageS,
          },
        ]
      : []),
    ...(s.alerts ?? []).map(({ id, ...a }) => ({ ...a, key: `${s.id}:${id}`, site: s.name })),
  ])
  const rank = (r: Row) => (isFresh(r) ? 0 : r.severity === 'critical' ? 1 : 2)
  return rows.sort((a, b) => rank(a) - rank(b) || (a.ageS ?? 0) - (b.ageS ?? 0)).slice(0, SHOWN_ALERTS)
}
export const isFresh = (r: Row) => r.ageS !== null && r.ageS <= TV_FRESH_S

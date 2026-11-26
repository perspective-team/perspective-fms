import 'server-only'
import { type ActivityData, FILTER_KINDS } from '@/lib/activity'
import { resolvePeriod } from '../reports/period'
import { listActivity, listUsers, summarize } from './activity.repository'
import type { ActivityQuery } from './activity.schema'

/**
 * Log aktivitas memakai jam asli (`audit_log.ts` = now() database), bukan jam simulator seperti laporan produksi:
 * login dan perubahan data terjadi di dunia nyata.
 */
export async function activity(q: ActivityQuery, now: Date = new Date()): Promise<ActivityData> {
  const p = resolvePeriod(q, now)
  const range = { from: p.from, to: p.to }
  const [list, summary, users] = await Promise.all([
    listActivity(range, {
      kinds: FILTER_KINDS[q.kind],
      user: q.user || undefined,
      q: q.q || undefined,
      limit: q.limit,
    }),
    summarize(range),
    listUsers(),
  ])
  return { periodLabel: p.label, ...list, summary, users }
}

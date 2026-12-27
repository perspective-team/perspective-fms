import 'server-only'
import { type ActivityData, FILTER_KINDS } from '@/lib/activity'
import { getRoles } from '../../auth/access'
import { currentSite } from '../../site-context'
import { resolvePeriod } from '../reports/period'
import { listAccountNames, listActivity, listCoreEvents, listUsers, summarize } from './activity.repository'
import type { ActivityQuery } from './activity.schema'

/**
 * Log aktivitas memakai jam asli (`audit_log.ts` = now() database), bukan jam simulator seperti laporan produksi:
 * login dan perubahan data terjadi di dunia nyata.
 */
export async function activity(q: ActivityQuery, now: Date = new Date()): Promise<ActivityData> {
  const p = resolvePeriod(q, now)
  const range = { from: p.from, to: p.to }
  const [coreEvents, accounts] = await Promise.all([
    listCoreEvents(range, currentSite().id),
    listAccountNames(),
  ])
  const [list, summary, users, roles] = await Promise.all([
    listActivity(range, coreEvents, accounts, {
      kinds: FILTER_KINDS[q.kind],
      user: q.user || undefined,
      q: q.q || undefined,
      limit: q.limit,
    }),
    summarize(range, coreEvents, accounts),
    listUsers(range, coreEvents, accounts),
    getRoles(),
  ])
  const customName = new Map(roles.filter((r) => !r.isBuiltin).map((r) => [r.id, r.name]))
  const items = list.items.map((it) => {
    const role = it.actor?.role && customName.get(it.actor.role)
    return it.actor && role ? { ...it, actor: { ...it.actor, role } } : it
  })
  return { periodLabel: p.label, total: list.total, items, summary, users }
}

import 'server-only'
import { KEYS } from '@fms/shared'
import { z } from 'zod'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { redis } from '../../redis'
import { getUnitShiftStats, getUnits } from './units.service'

const idSchema = z.string().regex(/^[A-Z]{2}-\d{2,3}$/, 'Kode unit tidak valid')

/** Jam site sekarang: jam simulasi kalau ada, kalau tidak jam server. */
export async function siteNow(): Promise<Date> {
  const t = await redis()
    .hget(KEYS.simClock, 'simTime')
    .catch(() => null)
  const d = t ? new Date(t) : new Date()
  return Number.isNaN(d.getTime()) ? new Date() : d
}

export async function listUnitsController() {
  await requireAccess()
  return ok(await getUnits())
}

export async function unitStatsController(rawId: string) {
  await requireAccess()
  const id = idSchema.parse(rawId)
  return ok(await getUnitShiftStats(id, await siteNow()))
}

/** GET /api/units/:id/history?days=N&offset=M (1..30 hari kalender site, default 7; offset hari mundur, Kemarin = 1). */
export async function historyController(req: Request, rawId: string) {
  await requireAccess('live')
  const id = idSchema.parse(rawId)
  const days = z.coerce
    .number()
    .int()
    .min(1)
    .max(30)
    .default(7)
    .parse(new URL(req.url).searchParams.get('days') ?? undefined)
  // offset: hari mundur (Kemarin = 1)
  const offset = z.coerce
    .number()
    .int()
    .min(0)
    .max(30)
    .default(0)
    .parse(new URL(req.url).searchParams.get('offset') ?? undefined)
  const { getUnitHistory } = await import('./history.service')
  return ok(await getUnitHistory(id, days, await siteNow(), offset))
}

/** GET /api/units/:id/track?hours=N (maks 24 jam ke belakang dari jam site). */
export async function trackController(req: Request, rawId: string) {
  await requireAccess('playback', 'live')
  const id = idSchema.parse(rawId)
  const hours = z.coerce
    .number()
    .min(0.25)
    .max(24)
    .default(1)
    .parse(new URL(req.url).searchParams.get('hours') ?? undefined)
  const to = await siteNow()
  const from = new Date(to.getTime() - hours * 3_600_000)
  const { track, trackEvents } = await import('./units.repository')
  const [points, events] = await Promise.all([track(id, from, to), trackEvents(id, from, to)])
  return ok({
    unitId: id,
    from: from.toISOString(),
    to: to.toISOString(),
    points,
    events: events.map((e) => ({ ...e, ts: e.ts.toISOString() })),
  })
}

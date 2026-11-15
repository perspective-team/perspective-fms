import 'server-only'
import { canAccess } from '@fms/domain'
import { type AccessKey, KEYS, type Role } from '@fms/shared'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getRoleAccess } from '../../auth/access'
import { requireAccess } from '../../auth/guard'
import { Errors, ok } from '../../http'
import { readyRedis } from '../../redis-ready'
import { resolveUnitPeriod, type UnitRange, unitPeriodQuery } from './unit-period'
import { unitFuel, unitMaintenance, unitPerformance, unitSafety } from './unit-tabs.service'
import { getUnitShiftStats, getUnits, unitsShiftSummary } from './units.service'
import { exportIdsSchema, exportUnits, idSchema } from './units-export'

/** Hak lihat kolom Produksi dan Fuel untuk role pemanggil. */
async function columnAccess(role: Role) {
  const access = await getRoleAccess()
  return { production: canAccess(access, role, 'production'), fuel: canAccess(access, role, 'fuel') }
}

/** Jam site sekarang: jam simulasi kalau ada, kalau tidak jam server. */
export async function siteNow(): Promise<Date> {
  const r = readyRedis()
  const t = r ? await r.hget(KEYS.simClock, 'simTime').catch(() => null) : null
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

/** GET /api/units/summary: ringkasan shift berjalan per unit. Produksi dan fuel dikosongkan di server tanpa haknya. */
export async function summaryController() {
  const user = await requireAccess('units')
  const { from, to, label } = resolveUnitPeriod('shift', await siteNow())
  const rows = await unitsShiftSummary({ from, to }, await columnAccess(user.role))
  return ok({ period: { label, from: from.toISOString(), to: to.toISOString() }, rows })
}

/** GET /api/units/export?ids=DT-101,DT-102: Excel sesuai urutan tabel. Kolom Produksi dan Fuel ikut hak role. */
export async function exportController(req: Request) {
  const user = await requireAccess('units')
  const ids = exportIdsSchema.parse(new URL(req.url).searchParams.get('ids') ?? '')
  const { file, filename } = await exportUnits(ids, await siteNow(), await columnAccess(user.role))
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}

type Tab = 'performance' | 'fuel' | 'safety' | 'maintenance'
const TAB_KEY = {
  performance: 'production',
  fuel: 'fuel',
  safety: 'safety',
  maintenance: 'maintenance',
} as const satisfies Record<Tab, AccessKey>

/** Isi tab per unit + periode. Cabang tab baru = satu entri di sini. */
const TAB_LOADERS: Partial<Record<Tab, (id: string, r: UnitRange) => Promise<unknown>>> = {
  performance: unitPerformance,
  fuel: unitFuel,
  safety: unitSafety,
  maintenance: unitMaintenance,
}

/** GET /api/units/:id/<tab>?period=: butuh kunci `units` dan kunci tab. */
export function tabController(tab: Tab) {
  return async (req: Request, rawId: string) => {
    await requireAccess('units')
    await requireAccess(TAB_KEY[tab])
    const id = idSchema.parse(rawId)
    const { period } = unitPeriodQuery.parse({
      period: new URL(req.url).searchParams.get('period') ?? undefined,
    })
    const load = TAB_LOADERS[tab]
    if (!load) throw Errors.notFound(tab)
    return ok(await load(id, resolveUnitPeriod(period, await siteNow())))
  }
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
  const { track, trackActivity, trackEvents } = await import('./units.repository')
  const [points, events, activity] = await Promise.all([
    track(id, from, to),
    trackEvents(id, from, to),
    trackActivity(id, from, to),
  ])
  return ok({
    unitId: id,
    from: from.toISOString(),
    to: to.toISOString(),
    points,
    events: events.map((e) => ({ ...e, ts: e.ts.toISOString() })),
    activity,
  })
}

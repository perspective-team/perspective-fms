import 'server-only'
import { accessKeysOf, canAccess } from '@fms/domain'
import { type AccessKey, KEYS, type RoleId } from '@fms/shared'
import { allowedTabs } from '@/lib/units'
import { getRoleAccess } from '../../auth/access'
import { requireAccess } from '../../auth/guard'
import { Errors, ok } from '../../http'
import { readyRedis } from '../../redis-ready'
import { xlsxResponse } from '../reports/excel'
import { trackQuery, trackWindow } from './track.schema'
import { parseUnitPeriod, resolveUnitPeriod, type UnitRange } from './unit-period'
import { unitFuel, unitMaintenance, unitPerformance, unitSafety } from './unit-tabs.service'
import { getUnitShiftStats, getUnits, unitsShiftSummary } from './units.service'
import { exportUnits, idSchema, unitExportQuery } from './units-export'

/** Hak lihat kolom Produksi dan Fuel untuk role pemanggil. */
async function columnAccess(role: RoleId) {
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
  const { from, to, label } = resolveUnitPeriod({ period: 'shift' }, await siteNow())
  const rows = await unitsShiftSummary({ from, to }, await columnAccess(user.role))
  return ok({ period: { label, from: from.toISOString(), to: to.toISOString() }, rows })
}

/** GET /api/units/export?q=&cls=&fleet=&box=&stopped=&sort=&dir=: Excel sesuai saringan dan urutan tabel. Kolom Produksi dan Fuel ikut hak role. */
export async function exportController(req: Request) {
  const user = await requireAccess('units')
  const q = unitExportQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  const { file, filename } = await exportUnits(q, await siteNow(), await columnAccess(user.role))
  return xlsxResponse(file, filename)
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

/** GET /api/units/:id/<tab>?period=&fromAt=&toAt=: butuh kunci `units` dan kunci tab. */
export function tabController(tab: Tab) {
  return async (req: Request, rawId: string) => {
    await requireAccess('units')
    await requireAccess(TAB_KEY[tab])
    const id = idSchema.parse(rawId)
    const q = parseUnitPeriod(new URL(req.url).searchParams)
    const load = TAB_LOADERS[tab]
    if (!load) throw Errors.notFound(tab)
    return ok(await load(id, resolveUnitPeriod(q, await siteNow())))
  }
}

/** GET /api/units/:id/export?period=&fromAt=&toAt=: Excel satu unit, cuma isi tab yang boleh dibuka role ini. */
export async function unitExportController(req: Request, rawId: string) {
  const user = await requireAccess('units')
  const id = idSchema.parse(rawId)
  const now = await siteNow()
  const range = resolveUnitPeriod(parseUnitPeriod(new URL(req.url).searchParams), now)
  const tabs = allowedTabs(accessKeysOf(await getRoleAccess(), user.role))
  if (tabs.length === 0) throw Errors.forbidden()
  const { exportUnit } = await import('./unit-export')
  const { file, filename } = await exportUnit(id, range, tabs, now)
  return xlsxResponse(file, filename)
}

/** GET /api/units/:id/history?period=&fromAt=&toAt=: periode sama dengan tab lain, bar per hari kalender site. */
export async function historyController(req: Request, rawId: string) {
  await requireAccess('live')
  const id = idSchema.parse(rawId)
  const q = parseUnitPeriod(new URL(req.url).searchParams)
  const { from, to } = resolveUnitPeriod(q, await siteNow())
  const { getUnitHistory } = await import('./history.service')
  return ok(await getUnitHistory(id, from, to))
}

/** GET /api/units/:id/track?period=shift|today|custom&fromAt=&toAt= (maks 24 jam), atau ?hours=N lama. */
export async function trackController(req: Request, rawId: string) {
  await requireAccess('playback', 'live')
  const id = idSchema.parse(rawId)
  const q = trackQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  const { from, to } = trackWindow(q, await siteNow())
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

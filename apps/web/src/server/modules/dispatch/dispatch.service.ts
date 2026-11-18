import 'server-only'
import { loadModelPayloads, openTruckSessions } from '@fms/db'
import { assignmentAcknowledged, fleetFigures, nominalPayload, statusOnAck } from '@fms/domain'
import { type PitArea, pitAt } from '@fms/domain/pit'
import { KEYS, type OrderKind, type UnitLive } from '@fms/shared'
import { readJsonFile } from '@fms/shared/config'
import { tr } from '@/lib/i18n'
import type { TabletSession } from '../../auth/session'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { roadGraph } from '../routes/road-graph'
import { findOne as findRoute } from '../routes/routes.repository'
import { recordAssignmentAck } from '../tablet/tablet-assignment'
import { publishTabletStatus } from '../tablet/tablet-hold'
import { siteNow } from '../units/units.controller'
import {
  activeFleetConflict,
  decideSuggestion,
  fleets,
  fleetTruckCount,
  getOrder,
  type InsertedOrder,
  insertOrder,
  openOrdersForUnit,
  openSuggestion,
  recentOrders,
  setFleetActive,
  suggestions,
  trucks,
} from './dispatch.repository'
import type { CreateOrderInput } from './dispatch.schema'

async function liveUnits(): Promise<Record<string, UnitLive>> {
  const raw = await redis().get(KEYS.liveSnapshot)
  const list = raw ? (JSON.parse(raw) as UnitLive[]) : []
  return Object.fromEntries(list.map((u) => [u.id, u]))
}

/** Polygon pit dari peta site (layer `pit` di `site-layout.geojson`); file di-cache `readJsonFile`. */
function pits(): PitArea[] {
  const fc = readJsonFile<{
    features: { properties: { layer?: string; name?: string }; geometry: PitArea['geometry'] }[]
  }>('data/site/site-layout.geojson')
  return fc.features
    .filter((f) => f.properties.layer === 'pit' && f.properties.name)
    .map((f) => ({ name: f.properties.name as string, geometry: f.geometry }))
}

export async function board() {
  const now = await siteNow()
  const [f, t, orders, open, sessions] = await Promise.all([
    fleets(),
    trucks(),
    recentOrders(new Date(now.getTime() - 2 * 3_600_000)),
    suggestions(['open']),
    openTruckSessions(db()),
  ])
  const bySession = new Map(sessions.map((s) => [s.unitId, s]))
  // sesi tablet terbuka (lencana Siap / Belum diterima); unit yang dijalankan simulator tanpa sesi: null
  const withSession = t.map((truck) => {
    const s = bySession.get(truck.id)
    return {
      ...truck,
      session: s
        ? {
            operatorName: s.operatorName,
            loginAt: s.loginAt.toISOString(),
            acknowledged: assignmentAcknowledged({ acknowledgedAt: s.acknowledgedAt, loginAt: s.loginAt }),
          }
        : null,
    }
  })
  const pitList = pits()
  const withPit = f.map((x) => ({
    ...x,
    pitName: x.loadLon != null && x.loadLat != null ? pitAt(x.loadLon, x.loadLat, pitList) : null,
  }))
  return { now: now.toISOString(), fleets: withPit, trucks: withSession, orders, suggestions: open }
}

/** Perkiraan efek pindah truk (angka perencanaan dari kalibrasi fleet). */
export async function previewMove(unitId: string, toFleetId: string | null) {
  const [f, t, payloads] = await Promise.all([fleets(), trucks(), loadModelPayloads(db())])
  const truck = t.find((x) => x.id === unitId)
  if (!truck) throw Errors.notFound(tr('Truk {0}', unitId))
  const payloadOf = (materialCode: string) => {
    const r = nominalPayload(payloads, truck.modelId, materialCode)
    if (r.source !== 'exact')
      logger.warn(
        { modelId: truck.modelId, materialCode, source: r.source },
        'payload model + material belum diisi',
      )
    return r.payload
  }
  const count = (id: string) => t.filter((x) => x.fleetId === id).length
  const fig = (id: string | null, delta: number) => {
    const fl = f.find((x) => x.id === id)
    if (!fl) return null
    const c = fl.calibration as { load_min: number; cycle_time_min_no_queue: number }
    const payload = payloadOf(fl.materialCode)
    const before = fleetFigures({
      trucks: count(fl.id),
      loadMin: c.load_min,
      cycleMinNoQueue: c.cycle_time_min_no_queue,
      payload,
    })
    const after = fleetFigures({
      trucks: count(fl.id) + delta,
      loadMin: c.load_min,
      cycleMinNoQueue: c.cycle_time_min_no_queue,
      payload,
    })
    return { fleetId: fl.id, before, after }
  }
  return { unitId, from: fig(truck.fleetId, -1), to: fig(toFleetId, +1) }
}

export type CreateOrderOpts = {
  suggestionId?: number | null
  /** penugasan diperbarui: boleh fleet yang sama dengan fleet truk sekarang (rute fleet berubah) */
  refresh?: boolean
  /** isian tambahan di `target` (mis. `replaces`, `breakdownId`) */
  target?: Record<string, unknown>
}

export type PreparedOrder = {
  input: CreateOrderInput
  at: Date
  row: OrderInsert
  route: Awaited<ReturnType<typeof findRoute>>
}

type OrderInsert = Parameters<typeof insertOrder>[0]

/** Semua cek perintah + bentuk baris `dispatch_order` (belum disimpan). */
export async function prepareOrder(
  input: CreateOrderInput,
  actor: string,
  opts: CreateOrderOpts = {},
): Promise<PreparedOrder> {
  const at = await siteNow()
  const t = await trucks()
  const live = await liveUnits()
  const unitLive = live[input.unitId]
  if (!unitLive) throw Errors.notFound(`Unit ${input.unitId}`)
  if (input.kind === 'assign_fleet') {
    const truck = t.find((x) => x.id === input.unitId)
    if (!truck) throw Errors.badRequest(tr('Pindah fleet hanya untuk dump truck.'))
    const same = truck.fleetId === (input.fleetId ?? null)
    if (same && !(opts.refresh && input.fleetId))
      throw Errors.conflict(tr('{0} sudah di fleet itu.', input.unitId))
    if (input.fleetId) {
      const fl = (await fleets()).find((x) => x.id === input.fleetId)
      if (!fl) throw Errors.notFound('Fleet')
      if (!fl.isActive) throw Errors.conflict(tr('{0} belum aktif. Aktifkan fleet dulu.', fl.name))
    }
  }
  if (unitLive.st === 'breakdown')
    throw Errors.conflict(tr('{0} sedang breakdown. Selesaikan perbaikan dulu.', input.unitId))

  const route = input.routeId ? await findRoute(input.routeId) : null
  if (input.routeId && (!route?.fromNode || !route.toNode || route.edges.length === 0))
    throw Errors.notFound(tr('Rute'))
  if (route) {
    const g = await roadGraph()
    const off = route.edges.find((e) => g.edges.get(e.edge)?.active === false)
    if (off)
      throw new AppError(
        409,
        'ROUTE_ROAD_INACTIVE',
        tr('Rute ini melewati ruas nonaktif {0}. Aktifkan ruasnya atau buat rute baru.', off.edge),
      )
  }

  const target: Record<string, unknown> = {}
  if (route) {
    target.routeId = route.id
    target.label = route.name
    target.nodeId = route.toNode
  }
  if (input.nodeId) target.nodeId = input.nodeId
  if (input.lon !== undefined) target.lon = input.lon
  if (input.lat !== undefined) target.lat = input.lat
  if (input.label) target.label = input.label
  if (input.reasonCode) target.reasonCode = input.reasonCode
  if (opts.refresh) target.refresh = true
  Object.assign(target, opts.target ?? {})

  return {
    input,
    at,
    route,
    row: {
      unitId: input.unitId,
      kind: input.kind,
      fleetId: input.fleetId ?? null,
      routeId: route?.id ?? null,
      target,
      note: input.note ?? null,
      createdBy: actor,
      at,
      suggestionId: opts.suggestionId ?? null,
    },
  }
}

/** Sesudah perintah tersimpan: worker (ops), papan + tablet (UI), dan simulator (operator tiruan). */
export async function announceOrder({ order, replaced }: InsertedOrder, p: PreparedOrder): Promise<void> {
  const { input, at, route } = p
  const actor = p.row.createdBy
  // perintah lama yang diganti: tablet membuang kartunya (Terima di kartu basi selalu 409)
  for (const id of replaced)
    await publishUi(
      { type: 'order_updated', data: { id, unitId: input.unitId, status: 'cancelled' } },
      input.unitId,
    )
  await publishOps({
    type: 'order_created',
    ts: at.toISOString(),
    actor,
    unitId: input.unitId,
    orderId: order.id,
  })
  await publishUi({ type: 'order', data: order as unknown as Record<string, unknown> }, input.unitId)
  await sendSim({
    cmd: 'order',
    unitId: input.unitId,
    kind: input.kind,
    orderId: order.id,
    fleetId: input.fleetId ?? null,
    nodeId: route?.toNode ?? input.nodeId,
    lon: input.lon,
    lat: input.lat,
    reasonCode: input.reasonCode ?? null,
    fromNode: route?.fromNode ?? undefined,
    edges: route?.edges,
    execute: false,
  })
}

export async function createOrder(input: CreateOrderInput, actor: string, opts: CreateOrderOpts = {}) {
  const p = await prepareOrder(input, actor, opts)
  const inserted = await insertOrder(p.row)
  await announceOrder(inserted, p)
  return inserted.order
}

/**
 * Setujui saran: semua atau tidak sama sekali. Semua truk dicek dulu (breakdown, fleet nonaktif, sudah di fleet
 * itu: 409 tanpa mengubah apa pun), baru keputusan + perintah dalam satu transaksi, diumumkan sesudah commit.
 */
export async function approveSuggestion(id: number, actor: string) {
  const stale = () => Errors.conflict(tr('Saran ini sudah diputuskan atau kedaluwarsa.'))
  const s = await openSuggestion(id)
  if (!s) throw stale()
  const preps: PreparedOrder[] = []
  for (const unitId of s.unitIds)
    preps.push(
      await prepareOrder({ unitId, kind: 'assign_fleet', fleetId: s.toFleetId }, actor, { suggestionId: id }),
    )
  const inserted = await db().begin(async (tx) => {
    if (!(await decideSuggestion(id, 'approved', actor, await siteNow(), tx))) throw stale()
    const out: InsertedOrder[] = []
    for (const p of preps) out.push(await insertOrder(p.row, tx))
    return out
  })
  for (const [i, o] of inserted.entries()) await announceOrder(o, preps[i] as PreparedOrder)
  await publishUi({ type: 'suggestion', data: { id, status: 'approved' } })
  return { id, status: 'approved', orders: inserted.map((o) => o.order) }
}

export async function rejectSuggestion(id: number, actor: string) {
  const s = await decideSuggestion(id, 'rejected', actor, await siteNow())
  if (!s) throw Errors.conflict(tr('Saran ini sudah diputuskan atau kedaluwarsa.'))
  await publishUi({ type: 'suggestion', data: { id, status: 'rejected' } })
  return { id, status: 'rejected' }
}

/** Postgres 23505 (unique_violation), opsional untuk index tertentu. */
export function isUniqueViolation(e: unknown, constraints?: string[]): boolean {
  const err = e as { code?: string; constraint_name?: string }
  return err?.code === '23505' && (!constraints || constraints.includes(err.constraint_name ?? ''))
}

function loaderInUse(loader: string, other: string) {
  return new AppError(
    409,
    'FLEET_LOADER_IN_USE',
    tr('{0} sedang dipakai {1} yang aktif. Nonaktifkan {1} dulu.', loader, other),
  )
}

export async function setFleet(id: string, active: boolean, actor: string, unitIds: string[] = []) {
  const f = (await fleets()).find((x) => x.id === id)
  if (!f) throw Errors.notFound('Fleet')
  if (!active && (await fleetTruckCount(id)) > 0) {
    throw Errors.conflict(tr('Masih ada truk di {0}. Pindahkan truknya dulu sebelum menonaktifkan.', f.name))
  }
  if (active && !f.isActive) {
    const other = await activeFleetConflict(id)
    if (other) throw loaderInUse(f.loaderUnitId, other.name)
  }
  const at = await siteNow()
  try {
    await setFleetActive(id, active, { by: actor, at })
  } catch (e) {
    // dua dispatcher bersamaan: index unik parsial yang menolak
    if (isUniqueViolation(e)) throw loaderInUse(f.loaderUnitId, tr('fleet lain'))
    throw e
  }
  await publishOps({ type: 'fleet_changed', ts: at.toISOString(), actor, fleetId: id, active })
  await sendSim({ cmd: 'fleet_active', fleetId: id, active })
  // fleet sudah aktif: truk yang ditolak (breakdown, dll.) dilewati dengan alasannya, truk lain tetap dapat perintah
  const orders = []
  const skipped: { unitId: string; reason: string }[] = []
  for (const unitId of unitIds) {
    try {
      orders.push(await createOrder({ unitId, kind: 'assign_fleet', fleetId: id }, actor))
    } catch (e) {
      if (!(e instanceof AppError)) logger.error({ err: e, unitId }, 'perintah aktivasi fleet gagal')
      skipped.push({
        unitId,
        reason:
          e instanceof AppError
            ? e.message
            : tr('Perintah ke {0} gagal dikirim. Kirim ulang dari papan Dispatch.', unitId),
      })
    }
  }
  // global (papan) + kanal tablet alat muat fleet ini (kartu Arahan penugasan ambil ulang)
  await publishUi({ type: 'order_updated', data: { kind: 'fleet', fleetId: id, active } }, f.loaderUnitId)
  return { id, active, orders, skipped }
}

/**
 * Operator menekan "Terima" di tablet asli: worker mencatat perintah diterima, simulator menjalankannya, lalu
 * status unit mengikuti jenis perintah (`statusOnAck`) kecuali unit sedang breakdown. Terima "Lanjut kerja"
 * juga dicatat sebagai penugasan diterima.
 */
export async function ackFromTablet(orderId: number, t: TabletSession) {
  const { unitId, operatorId } = t
  const o = await getOrder(orderId)
  if (!o || o.unitId !== unitId) throw Errors.notFound(tr('Perintah'))
  if (o.status !== 'sent') throw Errors.conflict(tr('Perintah ini sudah diterima atau dibatalkan.'))
  const at = await siteNow()
  const target = (o.target ?? {}) as {
    nodeId?: string
    lon?: number
    lat?: number
    reasonCode?: string
    routeId?: string
  }
  const route = target.routeId ? await findRoute(target.routeId) : null
  await publishOps({ type: 'order_acked', ts: at.toISOString(), actor: operatorId, unitId, orderId })
  await sendSim({
    cmd: 'order',
    unitId,
    kind: o.kind as CreateOrderInput['kind'],
    orderId,
    fleetId: o.fleetId,
    nodeId: target.nodeId,
    lon: target.lon,
    lat: target.lat,
    reasonCode: target.reasonCode ?? null,
    fromNode: route?.fromNode ?? undefined,
    edges: route?.edges,
    execute: true,
  })
  const next = statusOnAck(o.kind as OrderKind, { fleetId: o.fleetId, reasonCode: target.reasonCode })
  if (next && !(await openBreakdownForUnit(unitId))) {
    await publishTabletStatus({ unitId, actor: operatorId, at, ...next })
  }
  if (o.kind === 'resume') await recordAssignmentAck({ ...t, at })
  return { id: orderId, status: 'acknowledged' }
}

export { openOrdersForUnit }

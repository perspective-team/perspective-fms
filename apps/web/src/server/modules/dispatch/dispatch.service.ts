import 'server-only'
import { assignmentFor, type Db, loadFleetLimit, loadModelPayloads, openTruckSessions } from '@fms/db'
import {
  assignBlocked,
  assignmentAcknowledged,
  fleetFigures,
  fleetOverLimit,
  nominalPayload,
  statusOnAck,
} from '@fms/domain'
import { type PitArea, pitAt } from '@fms/domain/pit'
import { KEYS, type OrderKind, UNIT_ASSIGN_KINDS, type UnitAssignKind, type UnitLive } from '@fms/shared'
import { siteFiles } from '@fms/shared/master'
import { fleetLimitMessage } from '@/lib/fleet-limit'
import { tr } from '@/lib/i18n'
import type { TabletSession } from '../../auth/session'
import { db, type Tx } from '../../db'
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
  auditOrder,
  cancelDeferredOrder,
  decideSuggestion,
  dumpingArea,
  dumpingAreas,
  fleets,
  fleetTruckIds,
  getOrder,
  hasDumpOverride,
  hasWaitingOrder,
  type InsertedOrder,
  insertOrder,
  lockFleetLimit,
  openMoves,
  openOrdersForUnit,
  openSuggestion,
  recentOrders,
  setFleetActive,
  suggestions,
  truckPlacement,
  trucks,
} from './dispatch.repository'
import type { CreateOrderInput } from './dispatch.schema'

async function liveUnits(): Promise<Record<string, UnitLive>> {
  const raw = await redis().get(KEYS.liveSnapshot)
  const list = raw ? (JSON.parse(raw) as UnitLive[]) : []
  return Object.fromEntries(list.map((u) => [u.id, u]))
}

/** Polygon pit dari peta profil site aktif (layer `pit` di `site-layout.geojson`); file di-cache `readJsonFile`. */
function pits(): PitArea[] {
  const features = siteFiles.layout().features as {
    properties: { layer?: string; name?: string }
    geometry: PitArea['geometry']
  }[]
  return features
    .filter((f) => f.properties.layer === 'pit' && f.properties.name)
    .map((f) => ({ name: f.properties.name as string, geometry: f.geometry }))
}

export async function board() {
  const now = await siteNow()
  const [f, t, orders, moves, open, sessions, maxTrucks] = await Promise.all([
    fleets(),
    trucks(),
    recentOrders(new Date(now.getTime() - 2 * 3_600_000)),
    openMoves(),
    suggestions(['open']),
    openTruckSessions(db()),
    loadFleetLimit(db()),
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
  return {
    now: now.toISOString(),
    fleets: withPit,
    trucks: withSession,
    orders,
    moves,
    suggestions: open,
    maxTrucks,
  }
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
  /** bagian dari simpan, import, atau aktivasi fleet: batas hauler dicek lagi. Memindahkan satu truk tidak dibatasi */
  limited?: boolean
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
  const assign = isUnitAssign(input.kind) ? await assignTarget(input, t, unitLive.ld) : null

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
  Object.assign(target, assign ?? {}, opts.target ?? {})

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

const isUnitAssign = (kind: string): kind is UnitAssignKind =>
  (UNIT_ASSIGN_KINDS as readonly string[]).includes(kind)

/**
 * Cek Assign dari detail unit + isian `target`. Load: fleet aktif lain (nama fleet).
 * Dump: area dumping aktif bersimpul jalan, bukan titik buang yang sedang berlaku (dumpGeofenceId, dumpName, dumpNode).
 */
async function assignTarget(
  input: CreateOrderInput,
  truckList: Awaited<ReturnType<typeof trucks>>,
  loaded: boolean,
): Promise<Record<string, unknown>> {
  if (!truckList.some((x) => x.id === input.unitId))
    throw Errors.badRequest(tr('Penugasan hanya untuk dump truck.'))
  const place = await truckPlacement(input.unitId)
  if (input.kind === 'next_load' || input.kind === 'load_now') {
    if (input.fleetId === place.fleetId)
      throw Errors.conflict(tr('{0} sudah loading di fleet itu.', input.unitId))
    const fl = (await fleets()).find((x) => x.id === input.fleetId)
    if (!fl) throw Errors.notFound('Fleet')
    if (!fl.isActive) throw Errors.conflict(tr('{0} belum aktif. Aktifkan fleet dulu.', fl.name))
    if (assignBlocked(input.kind, loaded) === 'loaded')
      throw new AppError(
        409,
        'UNIT_LOADED',
        tr('Unit masih bermuatan. Dumping dulu atau pakai Next to load.'),
      )
    return { label: fl.name }
  }
  if (!place.fleetId)
    throw Errors.conflict(tr('{0} belum punya fleet. Pindahkan ke fleet dulu.', input.unitId))
  const area = await dumpingArea(input.dumpGeofenceId ?? '')
  if (!area) throw Errors.notFound(tr('Dumping point'))
  if (!area.isActive || !area.nodeId)
    throw Errors.conflict(
      tr('{0} tidak aktif atau belum tersambung jalan. Pilih dumping point lain.', area.name),
    )
  if (area.id === place.dumpGeofenceId)
    throw Errors.conflict(tr('{0} sudah dumping ke {1}.', input.unitId, area.name))
  if (assignBlocked(input.kind as UnitAssignKind, loaded) === 'empty')
    throw new AppError(409, 'UNIT_EMPTY', tr('Unit kosong. Pakai Next to dump.'))
  return { dumpGeofenceId: area.id, dumpName: area.name, dumpNode: area.nodeId }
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
    dumpNode: order.target?.dumpNode,
    execute: false,
  })
}

/**
 * null cuma untuk `refresh`: truknya masih punya perintah yang belum dijalankan, sedang menuju titik buang khusus,
 * atau baru saja pindah fleet.
 */
export async function createOrder(
  input: CreateOrderInput,
  actor: string,
  opts?: CreateOrderOpts & { refresh?: false },
): Promise<InsertedOrder['order']>
export async function createOrder(
  input: CreateOrderInput,
  actor: string,
  opts: CreateOrderOpts,
): Promise<InsertedOrder['order'] | null>
export async function createOrder(input: CreateOrderInput, actor: string, opts: CreateOrderOpts = {}) {
  const p = await prepareOrder(input, actor, opts)
  const inserted = await db().begin(async (tx) => {
    if (opts.limited && input.fleetId) {
      // dispatcher lain bisa mengisi fleet yang sama sesudah cek awal
      await lockFleetLimit(tx, input.fleetId)
      await checkFleetLimit(input.fleetId, [input.unitId], tx)
    }
    if (opts.refresh && input.fleetId) {
      // perintah dulu, baru isi fleet (lihat `checkFleetLimit`)
      if (await hasWaitingOrder(input.unitId, tx)) return null
      // penugasan baru melepas titik buang khusus; dibaca dari penugasan, bukan dari dump_now yang bisa saja basi
      if (await hasDumpOverride(input.unitId, tx)) return null
      if (!(await fleetTruckIds(input.fleetId, tx)).includes(input.unitId)) return null
    }
    const r = await insertOrder(p.row, tx)
    if (isUnitAssign(input.kind))
      await auditOrder(tx, {
        actor,
        action: 'unit_assign',
        orderId: r.order.id,
        data: { unitId: input.unitId, kind: input.kind, target: p.row.target, replaced: r.replaced },
      })
    return r
  })
  if (!inserted) return null
  await announceOrder(inserted, p)
  return inserted.order
}

/** Perintah dibatalkan tanpa pengganti: worker, papan + tablet, dan simulator melupakannya. */
export async function announceCancelled(o: { id: number; unitId: string }, actor: string, at: Date) {
  const { id, unitId } = o
  await publishOps({ type: 'order_cancelled', ts: at.toISOString(), actor, unitId, orderId: id })
  await publishUi({ type: 'order_updated', data: { id, unitId, status: 'cancelled' } }, unitId)
  await sendSim({ cmd: 'cancel_order', unitId, orderId: id })
}

/** Batalkan Next to dump/load yang belum berlaku (baris "Menunggu ..." di detail unit). */
export async function cancelAssign(id: number, actor: string) {
  const o = await db().begin(async (tx) => {
    const r = await cancelDeferredOrder(id, tx)
    if (r)
      await auditOrder(tx, {
        actor,
        action: 'unit_assign_cancel',
        orderId: id,
        data: { unitId: r.unitId, kind: r.kind, target: r.target },
      })
    return r
  })
  if (!o) throw Errors.conflict(tr('Penugasan ini sudah berlaku atau sudah dibatalkan.'))
  await announceCancelled(o, actor, await siteNow())
  return o
}

/** Penugasan dump truck (fleet, titik buang yang berlaku, Assign yang menunggu) + pilihan dialog Assign. */
export async function unitAssign(unitId: string) {
  const [assignment, dumps, f] = await Promise.all([assignmentFor(db(), unitId), dumpingAreas(), fleets()])
  return {
    assignment,
    dumps,
    fleets: f
      .filter((x) => x.isActive)
      .map((x) => ({ id: x.id, name: x.name, loadName: x.loadName, materialName: x.materialName })),
  }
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

function frontInUse(front: string, other: string) {
  return new AppError(
    409,
    'FLEET_FRONT_IN_USE',
    tr('{0} sedang dipakai {1} yang aktif. Nonaktifkan {1} dulu.', front, other),
  )
}

/** Tolak kalau `unitIds` ditambahkan ke fleet ini melebihi batas hauler. */
async function checkFleetLimit(fleetId: string, unitIds: string[], sql: Db | Tx = db()) {
  const max = await loadFleetLimit(sql)
  // perintah dulu, baru isi fleet: truk yang menerima di antara dua bacaan ini muncul di keduanya, bukan hilang
  const moves = await openMoves(sql)
  const inFleet = await fleetTruckIds(fleetId, sql)
  const waiting = fleetOverLimit({ fleetId, inFleet, asked: [...inFleet, ...unitIds], moves, max })
  if (waiting) throw new AppError(400, 'FLEET_LIMIT', fleetLimitMessage(max, waiting.length))
}

export async function setFleet(id: string, active: boolean, actor: string, unitIds: string[] = []) {
  const f = (await fleets()).find((x) => x.id === id)
  if (!f) throw Errors.notFound('Fleet')
  if (!active && (await fleetTruckIds(id)).length > 0) {
    throw Errors.conflict(tr('Masih ada truk di {0}. Pindahkan truknya dulu sebelum menonaktifkan.', f.name))
  }
  if (unitIds.length > 0) await checkFleetLimit(id, unitIds)
  if (active && !f.isActive) {
    const other = await activeFleetConflict(id)
    if (other) throw frontInUse(f.loadName, other.name)
  }
  const at = await siteNow()
  try {
    await setFleetActive(id, active, { by: actor, at })
  } catch (e) {
    // dua dispatcher bersamaan: index unik parsial yang menolak
    if (isUniqueViolation(e)) throw frontInUse(f.loadName, tr('fleet lain'))
    throw e
  }
  await publishOps({ type: 'fleet_changed', ts: at.toISOString(), actor, fleetId: id, active })
  await sendSim({ cmd: 'fleet_active', fleetId: id, active })
  // fleet sudah aktif: truk yang ditolak (breakdown, dll.) dilewati dengan alasannya, truk lain tetap dapat perintah
  const orders = []
  const skipped: { unitId: string; reason: string }[] = []
  for (const unitId of unitIds) {
    try {
      orders.push(await createOrder({ unitId, kind: 'assign_fleet', fleetId: id }, actor, { limited: true }))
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
  // papan dispatch (global); excavator tidak dipantau, jadi tidak ada kanal tablet alat muat
  await publishUi({ type: 'order_updated', data: { kind: 'fleet', fleetId: id, active } })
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
    dumpNode?: string
  }
  const next = statusOnAck(o.kind as OrderKind, { fleetId: o.fleetId, reasonCode: target.reasonCode })
  // perintah yang membuat unit jalan tidak boleh melewati P2H
  if (next?.status === 'operating') await (await import('../tablet/tablet.service')).requireP2h(t)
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
    dumpNode: target.dumpNode,
    execute: true,
  })
  if (next && !(await openBreakdownForUnit(unitId))) {
    await publishTabletStatus({ unitId, actor: operatorId, at, ...next })
  }
  if (o.kind === 'resume') await recordAssignmentAck({ ...t, at })
  return { id: orderId, status: 'acknowledged' }
}

export { openOrdersForUnit }

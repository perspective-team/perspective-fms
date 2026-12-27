import 'server-only'
import { loadModelPayloads } from '@fms/db'
import {
  type LoaderUnavailableReason,
  planLoaderReplacement,
  planReplacement,
  planSteps,
  type ReplacementFleet,
  type ReplacementTruck,
  type RoadGraph,
  splitWorkingTrucks,
  type TruckSpeedSpec,
  travelMinutes,
  type UnavailableReason,
} from '@fms/domain'
import { isHauler, isLoader, KEYS, type UnitLive } from '@fms/shared'
import type { FleetSaveResult, ReplacementView } from '@/lib/fleet-setting'
import { localized, tr } from '@/lib/i18n'
import type { OrderLite } from '@/lib/orders'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { insertOrder } from '../dispatch/dispatch.repository'
import { announceCancelled, announceOrder, prepareOrder } from '../dispatch/dispatch.service'
import { replaceFleetLoader, returnFleetLoader } from '../fleets/fleets.service'
import { roadGraph } from '../routes/road-graph'
import * as repo from './replacements.repository'
import type { ReplaceInput } from './replacements.schema'

const REASON_TEXT: Record<UnavailableReason, string> = localized({
  model_incompatible: 'model truk tidak bisa dimuat alat muat fleet ini',
  no_payload: 'payload material fleet ini belum diisi',
  breakdown: 'sedang breakdown',
  offline: 'sedang offline',
  maintenance: 'sedang maintenance',
})

async function liveUnits(): Promise<Map<string, UnitLive>> {
  const raw = await redis().get(KEYS.liveSnapshot)
  const list = raw ? (JSON.parse(raw) as UnitLive[]) : []
  return new Map(list.map((u) => [u.id, u]))
}

/** Perkiraan menit tiba (kosong) dari simpul terdekat posisi live ke simpul muat. */
function etaMin(
  g: RoadGraph,
  u: UnitLive | undefined,
  loadNode: string | null,
  speed: unknown,
): number | null {
  if (!u || !loadNode || !speed || !g.nodes.has(loadNode)) return null
  const near = g.nearestNode(g.proj.toXY(u.lon, u.lat))
  if (!near) return null
  const edges = near.id === loadNode ? [] : g.shortestEdges(near.id, loadNode)
  if (!edges) return null
  return Math.round(travelMinutes(planSteps(g, edges), speed as TruckSpeedSpec, false))
}

const toReplacementFleet = (f: repo.FleetRow): ReplacementFleet => ({
  id: f.id,
  name: f.name,
  isActive: f.isActive,
  loaderUnitId: f.loaderUnitId,
  loaderPasses: f.loaderSpecs ? (f.loaderSpecs.passes ?? {}) : null,
  materialCode: f.materialCode,
  loadMin: f.calibration.load_min,
  cycleMinNoQueue: f.calibration.cycle_time_min_no_queue,
  truckIds: f.truckIds,
})

/** Excavator breakdown yang jadi alat muat fleet aktif: kandidat excavator pengganti. */
async function loaderReplacements(unit: { id: string; modelId: string }): Promise<ReplacementView> {
  const unitId = unit.id
  const breakdownId = await openBreakdownForUnit(unitId)
  if (!breakdownId) return { kind: 'not_needed', unitId, reason: 'not_in_breakdown' }
  const open = await repo.openLoaderReplacement(breakdownId)
  if (open)
    return {
      kind: 'replaced',
      unitId,
      breakdownId,
      replacementUnitId: open.replacementUnitId,
      orderStatus: null,
    }
  const fleetId = await repo.activeFleetOfLoader(unitId)
  if (!fleetId) return { kind: 'not_needed', unitId, reason: 'no_fleet' }
  const [fleets, trucks, options, live] = await Promise.all([
    repo.fleetRows(),
    repo.truckRows(),
    repo.loaderOptionRows(fleetId),
    liveUnits(),
  ])
  const target = fleets.find((f) => f.id === fleetId)
  if (!target) return { kind: 'not_needed', unitId, reason: 'no_fleet' }
  const models = [
    ...new Set(trucks.filter((t) => target.truckIds.includes(t.unitId)).map((t) => t.modelId)),
  ].sort()
  const plan = planLoaderReplacement({
    target: {
      id: target.id,
      name: target.name,
      loaderUnitId: unitId,
      truckModels: models,
      calibration: target.calibration,
      workingTrucks: splitWorkingTrucks(target.truckIds, (id) => live.get(id)?.st).working.length,
    },
    options: options.map((o) => ({
      unitId: o.unitId,
      modelId: o.modelId,
      passes: o.specs.passes ?? {},
      cycleS: o.specs.cycle_s ?? null,
      status: live.get(o.unitId)?.st ?? null,
      location: live.get(o.unitId)?.loc ?? null,
      fleet: o.fleetId
        ? { id: o.fleetId, name: o.fleetName ?? o.fleetId, truckIds: o.fleetTruckIds ?? [] }
        : null,
    })),
  })
  return {
    kind: 'loader',
    unitId,
    modelId: unit.modelId,
    breakdownId,
    fleet: {
      id: target.id,
      name: target.name,
      loaderUnitId: target.loaderUnitId,
      materialCode: target.materialCode,
      materialName: target.materialName,
      loadMin: target.calibration.load_min,
      truckIds: target.truckIds,
    },
    plan,
  }
}

export async function replacements(unitId: string): Promise<ReplacementView> {
  const unit = await repo.unitInfo(unitId)
  if (!unit) throw Errors.notFound(tr('Unit {0}', unitId))
  if (isLoader(unit.cls)) return loaderReplacements(unit)
  if (!isHauler(unit.cls)) return { kind: 'not_needed', unitId, reason: 'unsupported' }
  const breakdownId = await openBreakdownForUnit(unitId)
  if (!breakdownId) return { kind: 'not_needed', unitId, reason: 'not_in_breakdown' }
  const done = await repo.replacementOrder(breakdownId)
  if (done)
    return { kind: 'replaced', unitId, breakdownId, replacementUnitId: done.unitId, orderStatus: done.status }
  const fleetId = await repo.openFleetOf(unitId)
  if (!fleetId) return { kind: 'not_needed', unitId, reason: 'no_fleet' }

  const [fleets, trucks, payloadRows, live, g] = await Promise.all([
    repo.fleetRows(),
    repo.truckRows(),
    loadModelPayloads(db()),
    liveUnits(),
    roadGraph(),
  ])
  const target = fleets.find((f) => f.id === fleetId)
  if (!target) return { kind: 'not_needed', unitId, reason: 'no_fleet' }
  const payloads: Record<string, Record<string, number>> = {}
  for (const p of payloadRows) payloads[p.modelId] = { ...payloads[p.modelId], [p.materialCode]: p.payload }
  const pool: ReplacementTruck[] = trucks.map((t) => {
    const u = live.get(t.unitId)
    return {
      unitId: t.unitId,
      modelId: t.modelId,
      fleetId: t.fleetId,
      status: u?.st ?? null,
      payloads: payloads[t.modelId] ?? {},
      etaMin: etaMin(g, u, target.loadNode, t.specs.speed),
      operatorName: t.operatorName,
      location: u?.loc ?? null,
    }
  })
  const plan = planReplacement({
    brokenUnitId: unitId,
    target: toReplacementFleet(target),
    fleets: fleets.filter((f) => f.isActive || f.id === target.id).map(toReplacementFleet),
    trucks: pool,
  })
  return {
    kind: 'truck',
    unitId,
    modelId: unit.modelId,
    breakdownId,
    fleet: {
      id: target.id,
      name: target.name,
      loaderUnitId: target.loaderUnitId,
      materialCode: target.materialCode,
      materialName: target.materialName,
    },
    plan,
  }
}

const noFleet = (unitId: string) =>
  new AppError(409, 'REPLACE_NO_FLEET', tr('{0} sudah dikeluarkan dari fleet. Muat ulang panel.', unitId))

/**
 * Tugaskan pengganti sekali jalan: truk rusak keluar dari fleet (aksi administratif, bukan perintah tablet)
 * dan pengganti mendapat perintah `assign_fleet` biasa. Permintaan kedua untuk breakdown yang sama: 409.
 */
const notBreakdown = (unitId: string) =>
  new AppError(409, 'REPLACE_NOT_BREAKDOWN', tr('{0} tidak sedang breakdown. Muat ulang panel.', unitId))

const LOADER_REASON_TEXT: Record<LoaderUnavailableReason, string> = localized({
  model_incompatible: 'tidak bisa memuat semua model truk di fleet ini',
  breakdown: 'sedang breakdown',
  offline: 'sedang offline',
  maintenance: 'sedang maintenance',
})

export type ReplaceResult =
  | { kind: 'truck'; order: OrderLite; breakdownId: number }
  | ({ kind: 'loader'; breakdownId: number; replacementUnitId: string } & FleetSaveResult)

/** Excavator pengganti mengambil alih alat muat fleet (lewat service fleet). Kedua kali: 409 REPLACE_ALREADY. */
async function replaceLoader(
  input: ReplaceInput,
  actor: string,
  view: ReplacementView,
): Promise<ReplaceResult> {
  if (view.kind === 'not_needed' && view.reason === 'not_in_breakdown') throw notBreakdown(input.brokenUnitId)
  if (view.kind === 'replaced')
    throw new AppError(
      409,
      'REPLACE_ALREADY',
      tr('{0} sudah diganti {1}. Muat ulang panel.', input.brokenUnitId, view.replacementUnitId),
    )
  if (view.kind !== 'loader') throw noFleet(input.brokenUnitId)
  const candidate = view.plan.candidates.find((c) => c.unitId === input.replacementUnitId)
  if (!candidate) {
    const why = view.plan.unavailable.find((u) => u.unitId === input.replacementUnitId)
    throw new AppError(
      409,
      'REPLACE_NOT_ELIGIBLE',
      why
        ? tr(
            '{0} tidak bisa dipakai: {1}. Pilih kandidat lain.',
            input.replacementUnitId,
            LOADER_REASON_TEXT[why.reason],
          )
        : tr(
            '{0} bukan kandidat pengganti {1}. Pilih kandidat dari daftar.',
            input.replacementUnitId,
            view.fleet.name,
          ),
    )
  }
  const res = await replaceFleetLoader({
    fleetId: view.fleet.id,
    brokenUnitId: input.brokenUnitId,
    replacementUnitId: candidate.unitId,
    breakdownId: view.breakdownId,
    donorFleetId: candidate.source?.fleetId ?? null,
    actor,
  })
  return { kind: 'loader', breakdownId: view.breakdownId, replacementUnitId: candidate.unitId, ...res }
}

/** Kembalikan excavator asli ke fleetnya setelah breakdown selesai. */
export async function returnLoader(breakdownId: number, actor: string): Promise<{ id: string }> {
  const open = await repo.openLoaderReplacement(breakdownId)
  if (!open) throw Errors.notFound(tr('Penggantian excavator Breakdown #{0}', breakdownId))
  if (await openBreakdownForUnit(open.brokenUnitId))
    throw new AppError(
      409,
      'REPLACE_RETURN_NOT_READY',
      tr('{0} masih breakdown. Selesaikan perbaikan dulu, baru kembalikan.', open.brokenUnitId),
    )
  return returnFleetLoader({
    replacementId: open.id,
    fleetId: open.fleetId,
    brokenUnitId: open.brokenUnitId,
    replacementUnitId: open.replacementUnitId,
    freedAreaIds: open.freedAreaIds,
    prevCalibration: open.prevCalibration,
    actor,
  })
}

export async function replace(input: ReplaceInput, actor: string): Promise<ReplaceResult> {
  const view = await replacements(input.brokenUnitId)
  if (isLoader((await repo.unitInfo(input.brokenUnitId))?.cls)) return replaceLoader(input, actor, view)
  if (view.kind === 'not_needed' && view.reason === 'unsupported')
    throw Errors.badRequest(
      tr('Cari pengganti hanya untuk hauler (dump truck, ADT) dan alat muat (excavator, wheel loader).'),
    )
  if (view.kind === 'not_needed' && view.reason === 'not_in_breakdown') throw notBreakdown(input.brokenUnitId)
  if (view.kind !== 'truck') throw noFleet(input.brokenUnitId)

  const candidate = view.plan.candidates.find((c) => c.unitId === input.replacementUnitId)
  if (!candidate) {
    const why = view.plan.unavailable.find((u) => u.unitId === input.replacementUnitId)
    throw new AppError(
      409,
      'REPLACE_NOT_ELIGIBLE',
      why
        ? tr(
            '{0} tidak bisa dipakai: {1}. Pilih kandidat lain.',
            input.replacementUnitId,
            REASON_TEXT[why.reason],
          )
        : tr(
            '{0} bukan kandidat pengganti {1}. Pilih kandidat dari daftar.',
            input.replacementUnitId,
            view.fleet.name,
          ),
    )
  }

  const p = await prepareOrder(
    { unitId: input.replacementUnitId, kind: 'assign_fleet', fleetId: view.fleet.id },
    actor,
    { target: { replaces: input.brokenUnitId, breakdownId: view.breakdownId, label: view.fleet.name } },
  )
  const at = p.at
  const { inserted, cancelled } = await db().begin(async (tx) => {
    if (await repo.lockPendingAssign(tx, input.replacementUnitId))
      throw new AppError(
        409,
        'REPLACE_NOT_ELIGIBLE',
        tr('{0} baru saja dapat perintah pindah fleet lain. Pilih kandidat lain.', input.replacementUnitId),
      )
    const cancelled = await repo.closeOpenMoves(tx, input.brokenUnitId, at)
    const closed = await repo.closeAssignment(tx, input.brokenUnitId, view.fleet.id, at)
    if (closed === 0) throw noFleet(input.brokenUnitId)
    await repo.insertDetachedAssignment(tx, {
      unitId: input.brokenUnitId,
      at,
      actor,
      reason: `Breakdown #${view.breakdownId}, diganti ${input.replacementUnitId}`,
      breakdownId: view.breakdownId,
    })
    const inserted = await insertOrder(p.row, tx)
    await repo.audit(tx, actor, view.breakdownId, {
      broken: input.brokenUnitId,
      replacement: input.replacementUnitId,
      fleetId: view.fleet.id,
    })
    return { inserted, cancelled }
  })
  for (const id of cancelled) await announceCancelled({ id, unitId: input.brokenUnitId }, actor, at)
  await publishOps({
    type: 'fleet_assigned',
    ts: at.toISOString(),
    actor,
    unitId: input.brokenUnitId,
    fleetId: null,
  })
  await sendSim({ cmd: 'assign_fleet', unitId: input.brokenUnitId, fleetId: null })
  await announceOrder(inserted, p)
  await publishUi({ type: 'site_changed', data: { kind: 'fleets', id: view.fleet.id } })
  return { kind: 'truck', order: inserted.order, breakdownId: view.breakdownId }
}

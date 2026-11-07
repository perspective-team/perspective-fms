import 'server-only'
import {
  type Db,
  deleteFleet as dbDeleteFleet,
  updateFleet as dbUpdateFleet,
  type FleetRouteWrite,
  haulRouteId,
  insertFleet,
  loadMaterials,
  loadModelPayloads,
  type MaterialRow,
  nextFleetId,
  returnRouteId,
  upsertFleetRoute,
} from '@fms/db'
import {
  dominantTruckModel,
  type FleetCycleBase,
  type FleetDraft,
  type FleetDraftContext,
  fleetCycleBase,
  fleetPlanFigures,
  matchFactor,
  planSteps,
  type TruckSpeedSpec,
  toCalibration,
  unitLabel,
  validateFleetDraft,
} from '@fms/domain'
import { type FleetCalibration, KEYS, type MaterialUnit, type UnitLive, type UnitStatus } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import {
  type FleetCard,
  type FleetPreview,
  type FleetSaveResult,
  type FleetSetting,
  fleetIssueText,
  type RouteGeo,
} from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { createOrder, isUniqueViolation } from '../dispatch/dispatch.service'
import { type RouteBetween, roadGraph, routeBetween } from '../routes/road-graph'
import { siteNow } from '../units/units.controller'
import * as repo from './fleets.repository'
import type { FleetDraftInput, PreviewFleetInput, UpdateFleetInput } from './fleets.schema'

const CALIBRATION_NOTE = 'Dihitung otomatis dari rute dan batas kecepatan (Setting fleet).'

let seedIds: Set<string> | null = null
const isSeed = (id: string) => {
  seedIds ??= new Set(masterFiles.fleets().map((f) => f.id))
  return seedIds.has(id)
}

type EditorData = {
  fleets: repo.FleetRow[]
  loaders: repo.LoaderRow[]
  dumps: repo.DumpRow[]
  trucks: repo.TruckRow[]
  materials: MaterialRow[]
  payloads: Record<string, Record<string, number>>
  status: Record<string, UnitStatus>
}

async function liveStatus(): Promise<Record<string, UnitStatus>> {
  const raw = await redis().get(KEYS.liveSnapshot)
  const list = raw ? (JSON.parse(raw) as UnitLive[]) : []
  return Object.fromEntries(list.map((u) => [u.id, u.st]))
}

async function loadEditorData(): Promise<EditorData> {
  const sql = db()
  const [fleets, loaders, dumps, trucks, materials, payloadRows, status] = await Promise.all([
    repo.fleetRows(),
    repo.loaderRows(),
    repo.dumpRows(),
    repo.truckRows(),
    loadMaterials(sql),
    loadModelPayloads(sql),
    liveStatus(),
  ])
  const payloads: Record<string, Record<string, number>> = {}
  for (const p of payloadRows) payloads[p.modelId] = { ...payloads[p.modelId], [p.materialCode]: p.payload }
  return { fleets, loaders, dumps, trucks, materials, payloads, status }
}

function draftContext(d: EditorData, editingId: string | null): FleetDraftContext {
  return {
    editingId,
    fleets: d.fleets.map((f) => ({
      id: f.id,
      name: f.name,
      isActive: f.isActive,
      loaderUnitId: f.loaderUnitId,
      loadGeofenceId: f.loadGeofenceId,
    })),
    loaders: d.loaders.map((l) => ({
      unitId: l.unitId,
      passes: l.specs.passes ?? {},
      loadArea: l.areaId ? { id: l.areaId, nodeId: l.areaNodeId, isActive: l.areaActive === true } : null,
    })),
    dumps: d.dumps,
    materials: d.materials.map((m) => ({ code: m.code, isActive: m.isActive })),
    trucks: d.trucks.map((t) => ({
      unitId: t.unitId,
      modelId: t.modelId,
      fleetId: t.fleetId,
      status: d.status[t.unitId] ?? null,
      payloads: d.payloads[t.modelId] ?? {},
    })),
  }
}

function validate(draft: FleetDraft, d: EditorData, editingId: string | null) {
  const [first] = validateFleetDraft(draft, draftContext(d, editingId))
  if (first) throw new AppError(400, 'FLEET_INVALID', fleetIssueText(first, { loader: draft.loaderUnitId }))
}

const noRoute = () =>
  new AppError(
    422,
    'NO_ROUTE',
    tr(
      'Titik buang tidak tersambung ke titik muat lewat jalan. Pilih titik buang lain atau perluas areanya.',
    ),
  )

type Plan = FleetPreview & { haulWrite: RouteBetween | null; retWrite: RouteBetween | null; unit: string }

const toGeo = (r: RouteBetween): RouteGeo => ({
  edges: r.edges,
  nodeIds: r.nodeIds,
  lengthM: r.lengthM,
  geometry: { type: 'LineString', coordinates: r.coordinates },
})

const baseFromCalibration = (c: FleetCalibration): FleetCycleBase => ({
  passes: c.passes_per_truck,
  loadMin: c.load_min,
  haulLoadedMin: c.haul_loaded_min,
  dumpMin: c.dump_min,
  returnEmptyMin: c.return_empty_min,
  cycleMinNoQueue: c.cycle_time_min_no_queue,
  haulKm: c.haul_km,
})

/** Rute + angka perencanaan. Fleet yang ada tanpa perubahan alat muat/titik muat/titik buang: rute & base tersimpan. */
async function computePlan(
  d: EditorData,
  p: { loaderUnitId: string; materialCode: string; dumpGeofenceId: string; truckIds: string[] },
  existing: repo.FleetRow | null,
): Promise<Plan> {
  const loader = d.loaders.find((l) => l.unitId === p.loaderUnitId)
  const dump = d.dumps.find((x) => x.id === p.dumpGeofenceId)
  if (!loader?.areaNodeId || !dump?.nodeId) throw noRoute()
  const routeChanged =
    !existing ||
    existing.loaderUnitId !== p.loaderUnitId ||
    existing.loadGeofenceId !== loader.areaId ||
    existing.dumpGeofenceId !== p.dumpGeofenceId

  const models = p.truckIds
    .map((id) => d.trucks.find((t) => t.unitId === id)?.modelId)
    .filter(Boolean) as string[]
  const passes = loader.specs.passes ?? {}
  const truckModel =
    dominantTruckModel(models, passes, d.payloads, p.materialCode) ??
    (existing && !routeChanged ? existing.calibration.truck_model : null)
  if (!truckModel)
    throw new AppError(
      400,
      'FLEET_INVALID',
      tr(
        'Belum ada model truk yang bisa dimuat {0} untuk material ini. Isi payload di Master Data.',
        p.loaderUnitId,
      ),
    )
  const specs = await repo.modelSpecs()
  const ts = specs.get(truckModel) ?? {}

  let base: FleetCycleBase
  let haul: RouteGeo
  let ret: RouteGeo
  let haulWrite: RouteBetween | null = null
  let retWrite: RouteBetween | null = null
  if (!routeChanged && existing?.haulRouteId && existing.returnRouteId) {
    const stored = await repo.storedRoutes([existing.haulRouteId, existing.returnRouteId])
    const g = await roadGraph()
    const geo = (id: string): RouteGeo => {
      const r = stored.find((x) => x.id === id)
      if (!r) throw noRoute()
      const coords =
        r.geometry?.coordinates ??
        routeBetween(g, r.fromNode, r.toNode)?.coordinates ??
        ([] as [number, number][])
      return {
        edges: r.edges,
        nodeIds: r.nodeIds,
        lengthM: r.lengthM,
        geometry: { type: 'LineString', coordinates: coords },
      }
    }
    haul = geo(existing.haulRouteId)
    ret = geo(existing.returnRouteId)
    base = baseFromCalibration(existing.calibration)
  } else {
    const g = await roadGraph()
    haulWrite = routeBetween(g, loader.areaNodeId, dump.nodeId)
    retWrite = routeBetween(g, dump.nodeId, loader.areaNodeId)
    if (!haulWrite || !retWrite) throw noRoute()
    haul = toGeo(haulWrite)
    ret = toGeo(retWrite)
    base = fleetCycleBase({
      passes: passes[truckModel] ?? 6,
      loaderCycleS: loader.specs.cycle_s ?? 28,
      truckDumpS: ts.dump_s ?? 60,
      speeds: ts.speed as unknown as TruckSpeedSpec,
      haul: planSteps(g, haulWrite.edges),
      ret: planSteps(g, retWrite.edges),
    })
  }
  const plan = fleetPlanFigures(base, {
    trucks: p.truckIds.length,
    payload: d.payloads[truckModel]?.[p.materialCode] ?? 0,
    truckWorkingLph: ts.fuel?.working_lph ?? 0,
    loaderWorkingLph: loader.specs.fuel?.working_lph ?? 0,
  })
  const material = d.materials.find((m) => m.code === p.materialCode)
  return {
    routeChanged,
    haul,
    ret,
    base,
    plan,
    truckModel,
    mixedModels: new Set(models).size > 1,
    haulWrite,
    retWrite,
    unit: material ? unitLabel(material.unit as MaterialUnit) : '',
  }
}

const routeWrite = (
  id: string,
  kind: 'haul' | 'return',
  fleetId: string,
  name: string,
  r: RouteBetween,
): FleetRouteWrite => ({
  id,
  // nama rute tersimpan di DB: selalu Bahasa Indonesia (pola rute bawaan)
  name: kind === 'haul' ? `${fleetId} angkut (${name})` : `${fleetId} kembali (${name})`,
  kind,
  fleetId,
  fromNode: r.nodeIds[0] as string,
  toNode: r.nodeIds[r.nodeIds.length - 1] as string,
  nodeIds: r.nodeIds,
  edges: r.edges,
  lengthM: r.lengthM,
  coordinates: r.coordinates,
})

function mapUnique(e: unknown, name: string, loader: string): never {
  if (isUniqueViolation(e, ['fleet_name_key']))
    throw new AppError(
      409,
      'FLEET_NAME_TAKEN',
      tr('Nama {0} sudah dipakai fleet lain. Pakai nama lain.', name),
    )
  if (isUniqueViolation(e, ['fleet_active_loader_key', 'fleet_active_load_area_key']))
    throw new AppError(
      409,
      'FLEET_LOADER_IN_USE',
      tr(
        '{0} atau area muatnya baru saja dipakai fleet aktif lain. Muat ulang lalu pilih excavator lain.',
        loader,
      ),
    )
  throw e
}

/** Worker (ops), simulator (muat ulang dari DB), dan semua layar + tablet alat muat. */
async function announce(
  id: string,
  active: boolean,
  actor: string,
  at: Date,
  loaders: string[],
  area: string | null,
) {
  await publishOps({ type: 'fleet_changed', ts: at.toISOString(), actor, fleetId: id, active })
  await sendSim({ cmd: 'fleets_changed' })
  await publishUi({ type: 'site_changed', data: { kind: 'fleets', id } })
  for (const l of new Set(loaders)) await publishUi({ type: 'site_changed', data: { kind: 'fleets', id } }, l)
  if (area) await publishUi({ type: 'site_changed', data: { kind: 'geofence', id: area } })
}

/** Perintah `assign_fleet` biasa per truk; truk yang ditolak masuk `skipped` dengan alasannya. */
async function moveTrucks(
  moves: { unitId: string; fleetId: string | null; refresh?: boolean }[],
  actor: string,
): Promise<Pick<FleetSaveResult, 'orders' | 'skipped'>> {
  const orders: FleetSaveResult['orders'] = []
  const skipped: FleetSaveResult['skipped'] = []
  for (const m of moves) {
    try {
      const o = await createOrder({ unitId: m.unitId, kind: 'assign_fleet', fleetId: m.fleetId }, actor, {
        refresh: m.refresh,
      })
      orders.push({ id: o.id, unitId: o.unitId })
    } catch (e) {
      // fleet sudah tersimpan: error apa pun cukup melewatkan truk ini, jangan jadi 500 dengan truk setengah pindah
      if (!(e instanceof AppError)) logger.error({ err: e, unitId: m.unitId }, 'perintah pindah fleet gagal')
      const reason =
        e instanceof AppError
          ? e.message
          : tr('Perintah ke {0} gagal dikirim. Kirim ulang dari papan Dispatch.', m.unitId)
      skipped.push({ unitId: m.unitId, reason })
    }
  }
  return { orders, skipped }
}

// ------------------------------------------------------------------- baca

export async function fleetSetting(): Promise<FleetSetting> {
  const d = await loadEditorData()
  const fleetName = new Map(d.fleets.map((f) => [f.id, f.name]))
  const fleets: FleetCard[] = d.fleets.map((f) => ({
    id: f.id,
    name: f.name,
    isActive: f.isActive,
    loaderUnitId: f.loaderUnitId,
    loaderModel: f.loaderModel,
    materialCode: f.materialCode,
    materialName: f.materialName,
    materialUnit: f.materialUnit,
    loadGeofenceId: f.loadGeofenceId,
    loadName: f.loadName,
    dumpGeofenceId: f.dumpGeofenceId,
    dumpName: f.dumpName,
    haulKm: f.haulKm,
    truckIds: f.truckIds,
    calibration: f.calibration,
    mfPlan: f.isActive
      ? matchFactor({
          trucks: f.truckIds.length,
          loadMin: f.calibration.load_min,
          cycleMinNoQueue: f.calibration.cycle_time_min_no_queue,
        })
      : 0,
    seed: isSeed(f.id),
    deleteBlock: deleteBlockOf(f),
    updatedAt: f.updatedAt.toISOString(),
    updatedByName: f.updatedByName,
  }))
  return {
    fleets,
    loaders: d.loaders.map((l) => {
      const used = d.fleets.find((f) => f.isActive && f.loaderUnitId === l.unitId)
      return {
        unitId: l.unitId,
        modelId: l.modelId,
        passes: l.specs.passes ?? {},
        loadArea: l.areaId
          ? {
              id: l.areaId,
              name: l.areaName ?? l.areaId,
              nodeId: l.areaNodeId,
              isActive: l.areaActive === true,
              materialCode: l.areaMaterial,
            }
          : null,
        usedBy: used ? { id: used.id, name: used.name } : null,
      }
    }),
    dumps: d.dumps,
    trucks: d.trucks.map((t) => ({
      unitId: t.unitId,
      modelId: t.modelId,
      fleetId: t.fleetId,
      fleetName: t.fleetId ? (fleetName.get(t.fleetId) ?? t.fleetId) : null,
      status: d.status[t.unitId] ?? null,
      payloads: d.payloads[t.modelId] ?? {},
    })),
    materials: d.materials.map((m) => ({ code: m.code, name: m.name, unit: m.unit, isActive: m.isActive })),
  }
}

function deleteBlockOf(f: repo.FleetRow): FleetCard['deleteBlock'] {
  if (f.isActive) return 'active'
  if (isSeed(f.id)) return 'seed'
  if (f.used) return 'used'
  return null
}

export async function previewFleet(input: PreviewFleetInput): Promise<FleetPreview> {
  const d = await loadEditorData()
  const existing = input.fleetId ? (d.fleets.find((f) => f.id === input.fleetId) ?? null) : null
  if (input.fleetId && !existing) throw Errors.notFound('Fleet')
  const {
    haulWrite: _h,
    retWrite: _r,
    unit: _u,
    ...preview
  } = await computePlan(d, { ...input, truckIds: input.truckIds ?? [] }, existing)
  return preview
}

// ------------------------------------------------------------------ tulis

export async function createFleet(input: FleetDraftInput, actor: string): Promise<FleetSaveResult> {
  const d = await loadEditorData()
  const draft: FleetDraft = { ...input }
  validate(draft, d, null)
  const plan = await computePlan(d, input, null)
  const loader = d.loaders.find((l) => l.unitId === input.loaderUnitId) as repo.LoaderRow
  const areaId = loader.areaId as string
  const materialChanged = loader.areaMaterial !== input.materialCode
  const at = await siteNow()
  const calibration = toCalibration(plan.base, plan.plan, {
    truckModel: plan.truckModel,
    unitLabel: plan.unit,
    note: CALIBRATION_NOTE,
  })

  let id: string
  try {
    id = await db().begin(async (tx) => {
      const s = tx as unknown as Db
      const id = await nextFleetId(s)
      await upsertFleetRoute(
        s,
        routeWrite(haulRouteId(id), 'haul', id, input.name, plan.haulWrite as RouteBetween),
        actor,
      )
      await upsertFleetRoute(
        s,
        routeWrite(returnRouteId(id), 'return', id, input.name, plan.retWrite as RouteBetween),
        actor,
      )
      await insertFleet(s, {
        id,
        name: input.name,
        loaderUnitId: input.loaderUnitId,
        materialCode: input.materialCode,
        loadGeofenceId: areaId,
        dumpGeofenceId: input.dumpGeofenceId,
        isActive: input.isActive,
        calibration,
        actor,
        at,
      })
      if (materialChanged) await repo.setLoadAreaMaterial(tx, areaId, input.materialCode, at)
      await repo.audit(tx, actor, 'fleet_create', id, { ...input })
      return id
    })
  } catch (e) {
    mapUnique(e, input.name, input.loaderUnitId)
  }
  await announce(id, input.isActive, actor, at, [input.loaderUnitId], materialChanged ? areaId : null)
  const moved = await moveTrucks(
    input.truckIds.map((unitId) => ({ unitId, fleetId: id })),
    actor,
  )
  return { id, ...moved }
}

export async function updateFleet(
  id: string,
  patch: UpdateFleetInput,
  actor: string,
): Promise<FleetSaveResult> {
  const d = await loadEditorData()
  const cur = d.fleets.find((f) => f.id === id)
  if (!cur) throw Errors.notFound('Fleet')
  const draft: FleetDraft = {
    name: patch.name ?? cur.name,
    loaderUnitId: patch.loaderUnitId ?? cur.loaderUnitId,
    materialCode: patch.materialCode ?? cur.materialCode,
    dumpGeofenceId: patch.dumpGeofenceId ?? cur.dumpGeofenceId,
    truckIds: patch.truckIds ?? cur.truckIds,
    isActive: patch.isActive ?? cur.isActive,
  }
  validate(draft, d, id)
  if (!draft.isActive && cur.truckIds.length > 0)
    throw Errors.conflict(
      tr('Masih ada truk di {0}. Pindahkan truknya dulu sebelum menonaktifkan.', cur.name),
    )
  const loader = d.loaders.find((l) => l.unitId === draft.loaderUnitId) as repo.LoaderRow
  const areaId = loader.areaId as string
  const dumpId = draft.dumpGeofenceId as string
  const routeChanged =
    draft.loaderUnitId !== cur.loaderUnitId || areaId !== cur.loadGeofenceId || dumpId !== cur.dumpGeofenceId
  if (routeChanged && cur.isActive && cur.truckIds.length > 0 && !patch.confirmRouteChange)
    throw new AppError(
      409,
      'FLEET_ROUTE_CONFIRM',
      tr(
        'Rute {0} berubah dan {1} truk menerima perintah baru. Konfirmasi dulu sebelum menyimpan.',
        cur.name,
        cur.truckIds.length,
      ),
    )
  const plan = routeChanged
    ? await computePlan(
        d,
        {
          loaderUnitId: draft.loaderUnitId as string,
          materialCode: draft.materialCode as string,
          dumpGeofenceId: dumpId,
          truckIds: draft.truckIds,
        },
        cur,
      )
    : null
  const materialChanged = loader.areaMaterial !== draft.materialCode
  const at = await siteNow()

  try {
    await db().begin(async (tx) => {
      const s = tx as unknown as Db
      let calibration: FleetCalibration | undefined
      if (plan?.haulWrite && plan.retWrite) {
        const haulId = cur.haulRouteId ?? haulRouteId(id)
        const retId = cur.returnRouteId ?? returnRouteId(id)
        await upsertFleetRoute(s, routeWrite(haulId, 'haul', id, draft.name, plan.haulWrite), actor)
        await upsertFleetRoute(s, routeWrite(retId, 'return', id, draft.name, plan.retWrite), actor)
        calibration = toCalibration(plan.base, plan.plan, {
          truckModel: plan.truckModel,
          unitLabel: plan.unit,
          note: CALIBRATION_NOTE,
        })
      }
      await dbUpdateFleet(s, id, {
        name: draft.name,
        loaderUnitId: draft.loaderUnitId as string,
        materialCode: draft.materialCode as string,
        loadGeofenceId: areaId,
        dumpGeofenceId: dumpId,
        isActive: draft.isActive,
        calibration,
        actor,
        at,
      })
      if (materialChanged) await repo.setLoadAreaMaterial(tx, areaId, draft.materialCode as string, at)
      await repo.audit(tx, actor, 'fleet_update', id, { ...patch, routeChanged })
    })
  } catch (e) {
    mapUnique(e, draft.name, draft.loaderUnitId as string)
  }
  await announce(
    id,
    draft.isActive,
    actor,
    at,
    [cur.loaderUnitId, draft.loaderUnitId as string],
    materialChanged ? areaId : null,
  )
  const before = new Set(cur.truckIds)
  const after = new Set(draft.truckIds)
  const moves = [
    ...draft.truckIds.filter((t) => !before.has(t)).map((unitId) => ({ unitId, fleetId: id })),
    ...cur.truckIds.filter((t) => !after.has(t)).map((unitId) => ({ unitId, fleetId: null })),
    ...(routeChanged && draft.isActive
      ? draft.truckIds.filter((t) => before.has(t)).map((unitId) => ({ unitId, fleetId: id, refresh: true }))
      : []),
  ]
  return { id, ...(await moveTrucks(moves, actor)) }
}

export async function deleteFleet(id: string, actor: string): Promise<{ id: string }> {
  const cur = (await repo.fleetRows()).find((f) => f.id === id)
  if (!cur) throw Errors.notFound('Fleet')
  const block = deleteBlockOf(cur)
  if (block) {
    const msg = {
      active: tr('{0} masih aktif. Nonaktifkan dulu sebelum menghapus.', cur.name),
      seed: tr('{0} fleet bawaan site, tidak bisa dihapus. Nonaktifkan saja kalau tidak dipakai.', cur.name),
      used: tr('{0} sudah punya riwayat ritase, perintah, atau penugasan. Nonaktifkan saja.', cur.name),
    }[block]
    throw new AppError(409, 'FLEET_IN_USE', msg)
  }
  const at = await siteNow()
  await db().begin(async (tx) => {
    await dbDeleteFleet(tx as unknown as Db, id)
    await repo.audit(tx, actor, 'fleet_delete', id, { name: cur.name })
  })
  await announce(id, false, actor, at, [cur.loaderUnitId], null)
  return { id }
}

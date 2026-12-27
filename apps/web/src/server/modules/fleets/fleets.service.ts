import 'server-only'
import {
  type Db,
  deleteFleet as dbDeleteFleet,
  updateFleet as dbUpdateFleet,
  type FleetRouteWrite,
  haulRouteId,
  insertFleet,
  loadFleetLimit,
  loadMaterials,
  loadModelPayloads,
  type MaterialRow,
  nextFleetId,
  returnRouteId,
  upsertFleetRoute,
} from '@fms/db'
import {
  DEFAULT_LOAD_MIN,
  dominantTruckModel,
  type FleetCycleBase,
  type FleetDraft,
  type FleetDraftContext,
  type FleetMove,
  fleetCycleBase,
  fleetPlanFigures,
  loaderSwapCalibration,
  matchFactor,
  planSteps,
  type RoadGraph,
  type TruckSpeedSpec,
  toCalibration,
  unitLabel,
  validateFleetDraft,
} from '@fms/domain'
import { type FleetCalibration, KEYS, type MaterialUnit, type UnitLive, type UnitStatus } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import {
  type FleetCard,
  type FleetImportPreview,
  type FleetImportResult,
  type FleetImportRow,
  type FleetPreview,
  type FleetSaveResult,
  type FleetSetting,
  fleetIssueText,
  type RouteGeo,
} from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { openMoves } from '../dispatch/dispatch.repository'
import { createOrder, isUniqueViolation } from '../dispatch/dispatch.service'
import { type RouteBetween, roadGraph, routeBetween } from '../routes/road-graph'
import { notifyAssignmentChanged } from '../tablet/tablet-assignment'
import { siteNow } from '../units/units.controller'
import { buildTemplate, type ImportLookups, readFleetSheet, rowToDraft } from './fleet-import'
import * as repo from './fleets.repository'
import type { FleetDraftInput, ImportFleetItem, PreviewFleetInput, UpdateFleetInput } from './fleets.schema'

const CALIBRATION_NOTE = 'Dihitung otomatis dari rute dan batas kecepatan (Setting fleet).'

// tidak di-cache per proses: profil site ikut request (file sudah di-cache readJsonFile)
const isSeed = (id: string) => masterFiles.fleets().some((f) => f.id === id)

type EditorData = {
  fleets: repo.FleetRow[]
  fronts: repo.FrontRow[]
  dumps: repo.DumpRow[]
  trucks: repo.TruckRow[]
  materials: MaterialRow[]
  payloads: Record<string, Record<string, number>>
  status: Record<string, UnitStatus>
  maxTrucks: number
  moves: FleetMove[]
}

async function liveStatus(): Promise<Record<string, UnitStatus>> {
  const raw = await redis().get(KEYS.liveSnapshot)
  const list = raw ? (JSON.parse(raw) as UnitLive[]) : []
  return Object.fromEntries(list.map((u) => [u.id, u.st]))
}

async function loadEditorData(): Promise<EditorData> {
  const sql = db()
  const [fleets, fronts, dumps, trucks, materials, payloadRows, status, maxTrucks, moves] = await Promise.all(
    [
      repo.fleetRows(),
      repo.frontRows(),
      repo.dumpRows(),
      repo.truckRows(),
      loadMaterials(sql),
      loadModelPayloads(sql),
      liveStatus(),
      loadFleetLimit(sql),
      openMoves(sql),
    ],
  )
  const payloads: Record<string, Record<string, number>> = {}
  for (const p of payloadRows) payloads[p.modelId] = { ...payloads[p.modelId], [p.materialCode]: p.payload }
  return { fleets, fronts, dumps, trucks, materials, payloads, status, maxTrucks, moves }
}

function draftContext(d: EditorData, editingId: string | null): FleetDraftContext {
  return {
    editingId,
    maxTrucks: d.maxTrucks,
    moves: d.moves,
    fleets: d.fleets.map((f) => ({
      id: f.id,
      name: f.name,
      isActive: f.isActive,
      loadGeofenceId: f.loadGeofenceId,
    })),
    fronts: d.fronts.map((f) => ({ id: f.id, nodeId: f.nodeId, isActive: f.isActive })),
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
  if (first) throw new AppError(400, 'FLEET_INVALID', fleetIssueText(first, { front: frontName(d, draft) }))
}

const frontName = (d: EditorData, draft: { loadGeofenceId: string | null }) =>
  d.fronts.find((f) => f.id === draft.loadGeofenceId)?.name ?? draft.loadGeofenceId

/** Waktu muat per truk front itu (menit), bawaan kalau belum diisi di Site Editor. */
const loadMinOf = (f: repo.FrontRow) => (f.loadMin && f.loadMin > 0 ? f.loadMin : DEFAULT_LOAD_MIN)

const noRoute = () =>
  new AppError(
    422,
    'NO_ROUTE',
    tr(
      'Dumping point tidak tersambung ke front loading lewat jalan. Pilih dumping point lain atau perluas areanya.',
    ),
  )

type Plan = FleetPreview & { haulWrite: RouteBetween | null; retWrite: RouteBetween | null; unit: string }

const toGeo = (r: RouteBetween): RouteGeo => ({
  edges: r.edges,
  nodeIds: r.nodeIds,
  lengthM: r.lengthM,
  geometry: { type: 'LineString', coordinates: r.coordinates },
})

/** Titik henti area muat/buang dipindah di Site Editor sejak rute disimpan: rute dihitung ulang. */
const stopMoved = (f: repo.FleetRow, loadNode: string | null, dumpNode: string | null) =>
  f.haulFrom !== loadNode || f.haulTo !== dumpNode

/** Rute tersimpan lewat ruas yang sudah dinonaktifkan di Site Editor: dianggap rute berubah, dihitung ulang. */
async function usesInactiveRoad(routeIds: (string | null)[]): Promise<boolean> {
  const ids = routeIds.filter((x): x is string => Boolean(x))
  if (ids.length === 0) return false
  const g = await roadGraph()
  return (await repo.storedRoutes(ids)).some((r) =>
    r.edges.some((e) => g.edges.get(e.edge)?.active === false),
  )
}

const baseFromCalibration = (c: FleetCalibration): FleetCycleBase => ({
  passes: c.passes_per_truck,
  loadMin: c.load_min,
  haulLoadedMin: c.haul_loaded_min,
  dumpMin: c.dump_min,
  returnEmptyMin: c.return_empty_min,
  cycleMinNoQueue: c.cycle_time_min_no_queue,
  haulKm: c.haul_km,
})

/**
 * Rute + angka perencanaan. Fleet yang ada tanpa perubahan front/titik buang: rute tersimpan, base dihitung ulang
 * cuma kalau waktu muat front diubah di Site Editor.
 */
async function computePlan(
  d: EditorData,
  p: { loadGeofenceId: string; materialCode: string; dumpGeofenceId: string; truckIds: string[] },
  existing: repo.FleetRow | null,
): Promise<Plan> {
  const front = d.fronts.find((f) => f.id === p.loadGeofenceId)
  const dump = d.dumps.find((x) => x.id === p.dumpGeofenceId)
  if (!front?.nodeId || !dump?.nodeId) throw noRoute()
  const loadMin = loadMinOf(front)
  const routeChanged =
    !existing ||
    existing.loadGeofenceId !== front.id ||
    existing.dumpGeofenceId !== p.dumpGeofenceId ||
    stopMoved(existing, front.nodeId, dump.nodeId) ||
    (await usesInactiveRoad([existing.haulRouteId, existing.returnRouteId]))

  const models = p.truckIds
    .map((id) => d.trucks.find((t) => t.unitId === id)?.modelId)
    .filter(Boolean) as string[]
  const truckModel =
    dominantTruckModel(models, null, d.payloads, p.materialCode) ??
    (existing && !routeChanged ? existing.calibration.truck_model : null)
  if (!truckModel)
    throw new AppError(
      400,
      'FLEET_INVALID',
      tr('Belum ada model truk dengan payload material ini. Isi payload di Master Data.'),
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
    const prev = baseFromCalibration(existing.calibration)
    // waktu muat front diubah di Site Editor: cycle time ikut, rute tetap
    base =
      Math.abs(prev.loadMin - loadMin) < 0.05
        ? prev
        : { ...prev, loadMin, cycleMinNoQueue: prev.cycleMinNoQueue - prev.loadMin + loadMin }
  } else {
    const g = await roadGraph()
    haulWrite = routeBetween(g, front.nodeId, dump.nodeId)
    retWrite = routeBetween(g, dump.nodeId, front.nodeId)
    if (!haulWrite || !retWrite) throw noRoute()
    haul = toGeo(haulWrite)
    ret = toGeo(retWrite)
    base = fleetCycleBase({
      loadMin,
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
    // excavator tidak dipantau: BBM-nya di luar fuel ratio fleet
    loaderWorkingLph: 0,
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

function mapUnique(e: unknown, name: string, front: string): never {
  if (isUniqueViolation(e, ['fleet_name_key']))
    throw new AppError(
      409,
      'FLEET_NAME_TAKEN',
      tr('Nama {0} sudah dipakai fleet lain. Pakai nama lain.', name),
    )
  if (isUniqueViolation(e, ['fleet_active_loader_key', 'fleet_active_load_area_key']))
    throw new AppError(
      409,
      'FLEET_FRONT_IN_USE',
      tr('{0} baru saja dipakai fleet aktif lain. Muat ulang lalu pilih front lain.', front),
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

/**
 * Perintah `assign_fleet` biasa per truk; truk yang ditolak masuk `skipped` dengan alasannya. Penyegaran yang
 * dilewati (`createOrder`) tidak dilaporkan: tablet truk itu cuma disuruh memuat ulang rute dan titik buangnya, karena
 * `site_changed fleets` dari `announce` tidak diteruskan ke tablet.
 */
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
        // penyegaran tidak menambah truk
        limited: !m.refresh,
      })
      if (o) orders.push({ id: o.id, unitId: o.unitId })
      else await afterCommit('kabar rute baru ke tablet', () => notifyAssignmentChanged(m.unitId))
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
    haulGroup: f.haulGroup,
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
    maxTrucks: d.maxTrucks,
    moves: d.moves,
    fleets,
    fronts: d.fronts.map((g) => {
      const used = d.fleets.find((f) => f.isActive && f.loadGeofenceId === g.id)
      return {
        id: g.id,
        name: g.name,
        nodeId: g.nodeId,
        isActive: g.isActive,
        materialCode: g.materialCode,
        loadMin: loadMinOf(g),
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

/** Fleet baru yang sudah lolos validasi: rute + kalibrasi siap ditulis. Dipakai Fleet baru dan import Excel. */
type CreatePlan = {
  input: FleetDraftInput
  plan: Plan
  areaId: string
  materialChanged: boolean
  calibration: FleetCalibration
}

async function planCreate(d: EditorData, input: FleetDraftInput): Promise<CreatePlan> {
  const plan = await computePlan(d, input, null)
  const front = d.fronts.find((f) => f.id === input.loadGeofenceId) as repo.FrontRow
  return {
    input,
    plan,
    areaId: front.id,
    materialChanged: front.materialCode !== input.materialCode,
    calibration: toCalibration(plan.base, plan.plan, {
      truckModel: plan.truckModel,
      unitLabel: plan.unit,
      note: CALIBRATION_NOTE,
    }),
  }
}

/** Tulis fleet baru di transaksi pemanggil: kode berikutnya, dua rute, fleet, material area muat, audit. */
async function insertCreate(
  tx: Tx,
  c: CreatePlan,
  actor: string,
  at: Date,
  audit: Record<string, unknown> = {},
): Promise<string> {
  const s = tx as unknown as Db
  const { input } = c
  const id = await nextFleetId(s)
  await upsertFleetRoute(
    s,
    routeWrite(haulRouteId(id), 'haul', id, input.name, c.plan.haulWrite as RouteBetween),
    actor,
  )
  await upsertFleetRoute(
    s,
    routeWrite(returnRouteId(id), 'return', id, input.name, c.plan.retWrite as RouteBetween),
    actor,
  )
  await insertFleet(s, {
    id,
    name: input.name,
    materialCode: input.materialCode,
    loadGeofenceId: c.areaId,
    dumpGeofenceId: input.dumpGeofenceId,
    isActive: input.isActive,
    haulGroup: input.haulGroup,
    calibration: c.calibration,
    actor,
    at,
  })
  if (c.materialChanged) await repo.setLoadAreaMaterial(tx, c.areaId, input.materialCode, at)
  await repo.audit(tx, actor, 'fleet_create', id, { ...input, ...audit })
  return id
}

/** Sesudah commit: kabari worker/simulator/layar, lalu perintah pindah fleet ke truknya. */
async function afterCreate(id: string, c: CreatePlan, actor: string, at: Date) {
  const { input } = c
  await announce(id, input.isActive, actor, at, [], c.materialChanged ? c.areaId : null)
  return moveTrucks(
    input.truckIds.map((unitId) => ({ unitId, fleetId: id })),
    actor,
  )
}

export async function createFleet(input: FleetDraftInput, actor: string): Promise<FleetSaveResult> {
  const d = await loadEditorData()
  const draft: FleetDraft = { ...input }
  validate(draft, d, null)
  const c = await planCreate(d, input)
  const at = await siteNow()
  let id: string
  try {
    id = await db().begin((tx) => insertCreate(tx, c, actor, at))
  } catch (e) {
    mapUnique(e, input.name, frontName(d, input) ?? '')
  }
  return { id, ...(await afterCreate(id, c, actor, at)) }
}

// ------------------------------------------------------- import Excel (F-4)

const normName = (s: string) => s.trim().toLowerCase()

function importLookups(d: EditorData): ImportLookups {
  return {
    fronts: d.fronts.map((f) => ({ id: f.id, name: f.name })),
    materials: d.materials.filter((m) => m.isActive).map((m) => ({ code: m.code, name: m.name })),
    dumps: d.dumps.map((x) => ({ id: x.id, name: x.name, materialCode: x.materialCode })),
    trucks: d.trucks.map((t) => ({ unitId: t.unitId, modelId: t.modelId })),
  }
}

/**
 * Status tiap baris import, berurutan seperti di file. Nama fleet yang sudah ada = dilewati (import ulang aman).
 * Baris lain lewat aturan editor yang sama (`validateFleetDraft` + rute `planCreate`); baris yang lolos ikut jadi
 * konteks baris berikutnya (nama, excavator, area muat, truk tidak boleh dobel di satu file).
 */
async function checkImport(
  d: EditorData,
  rows: { n: number; draft: FleetDraft; dumpName: string | null; errors: string[] }[],
): Promise<(FleetImportRow & { create?: CreatePlan })[]> {
  const ctx = draftContext(d, null)
  const existing = new Set(d.fleets.map((f) => normName(f.name)))
  const truckRow = new Map<string, number>()
  const out: (FleetImportRow & { create?: CreatePlan })[] = []
  for (const r of rows) {
    const view = { n: r.n, ...r.draft, dumpName: r.dumpName }
    if (r.draft.name && existing.has(normName(r.draft.name))) {
      out.push({ ...view, status: 'skip', errors: [] })
      continue
    }
    const errors = [...r.errors]
    if (errors.length === 0) {
      for (const i of validateFleetDraft(r.draft, ctx))
        errors.push(fleetIssueText(i, { front: frontName(d, r.draft) }))
      for (const t of r.draft.truckIds) {
        const at = truckRow.get(t)
        if (at) errors.push(tr('{0} sudah dipakai baris {1}. Satu truk hanya boleh di satu fleet.', t, at))
      }
    }
    let create: CreatePlan | undefined
    if (errors.length === 0) {
      try {
        create = await planCreate(d, r.draft as FleetDraftInput)
      } catch (e) {
        if (!(e instanceof AppError)) throw e
        errors.push(e.message)
      }
    }
    if (create) {
      ctx.fleets.push({
        id: `row-${r.n}`,
        name: r.draft.name,
        isActive: r.draft.isActive,
        loadGeofenceId: create.areaId,
      })
      for (const t of r.draft.truckIds) truckRow.set(t, r.n)
    }
    out.push({ ...view, status: create ? 'new' : 'error', errors, create })
  }
  return out
}

/** Template Excel berisi front loading, material, titik buang, dan truk site ini. */
export async function fleetImportTemplate(): Promise<Buffer> {
  return buildTemplate(importLookups(await loadEditorData()))
}

/** Pratinjau import: baca file, cek tiap baris. Tidak menulis apa pun. */
export async function previewFleetImport(file: ArrayBuffer): Promise<FleetImportPreview> {
  const sheet = await readFleetSheet(file)
  if ('error' in sheet) throw new AppError(400, 'FLEET_IMPORT_FILE', sheet.error)
  const d = await loadEditorData()
  const lookups = importLookups(d)
  const rows = await checkImport(
    d,
    sheet.rows.map((r) => ({ n: r.n, ...rowToDraft(r, lookups) })),
  )
  return {
    rows: rows.map(({ create: _c, ...r }) => r),
    summary: {
      new: rows.filter((r) => r.status === 'new').length,
      skip: rows.filter((r) => r.status === 'skip').length,
      error: rows.filter((r) => r.status === 'error').length,
    },
  }
}

/**
 * Simpan baris baru hasil pratinjau dalam satu transaksi; dicek ulang dulu, satu baris salah = semua ditolak.
 * Nama yang sudah ada dilewati, jadi kirim ulang tidak membuat fleet kembar.
 */
export async function importFleets(items: ImportFleetItem[], actor: string): Promise<FleetImportResult> {
  const d = await loadEditorData()
  const rows = await checkImport(
    d,
    items.map(({ n, ...draft }) => ({ n, draft, dumpName: null, errors: [] })),
  )
  const bad = rows.find((r) => r.status === 'error')
  if (bad)
    throw new AppError(
      400,
      'FLEET_IMPORT_INVALID',
      tr('Baris {0} tidak valid: {1} Pratinjau ulang lalu import.', bad.n, bad.errors[0] ?? ''),
    )
  const existing = rows.filter((r) => r.status === 'skip').map((r) => r.name)
  const todo = rows.flatMap((r) => (r.create ? [r.create] : []))
  if (todo.length === 0) return { created: [], existing, orders: [], skipped: [] }
  const at = await siteNow()
  let ids: string[]
  try {
    ids = await db().begin(async (tx) => {
      const out: string[] = []
      for (const c of todo) out.push(await insertCreate(tx, c, actor, at, { source: 'excel' }))
      return out
    })
  } catch (e) {
    mapUnique(e, todo.map((c) => c.input.name).join(', '), todo.map((c) => frontName(d, c.input)).join(', '))
  }
  const orders: FleetSaveResult['orders'] = []
  const skipped: FleetSaveResult['skipped'] = []
  for (const [i, c] of todo.entries()) {
    const moved = await afterCreate(ids[i] as string, c, actor, at)
    orders.push(...moved.orders)
    skipped.push(...moved.skipped)
  }
  return {
    created: todo.map((c, i) => ({ id: ids[i] as string, name: c.input.name })),
    existing,
    orders,
    skipped,
  }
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
    loadGeofenceId: patch.loadGeofenceId ?? cur.loadGeofenceId,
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
  const front = d.fronts.find((f) => f.id === draft.loadGeofenceId) as repo.FrontRow
  const areaId = front.id
  const dumpId = draft.dumpGeofenceId as string
  const routeChanged =
    areaId !== cur.loadGeofenceId ||
    dumpId !== cur.dumpGeofenceId ||
    stopMoved(cur, front.nodeId, d.dumps.find((x) => x.id === dumpId)?.nodeId ?? null) ||
    (await usesInactiveRoad([cur.haulRouteId, cur.returnRouteId]))
  // waktu muat front diubah di Site Editor: kalibrasi dihitung ulang tanpa mengubah rute (truk tidak diberi perintah)
  const loadChanged = Math.abs(cur.calibration.load_min - loadMinOf(front)) >= 0.05
  if (routeChanged && cur.isActive && cur.truckIds.length > 0 && !patch.confirmRouteChange)
    throw new AppError(
      409,
      'FLEET_ROUTE_CONFIRM',
      tr(
        'Rute {0} berubah dan sampai {1} truk menerima perintah baru. Konfirmasi dulu sebelum menyimpan.',
        cur.name,
        cur.truckIds.length,
      ),
    )
  const plan =
    routeChanged || loadChanged
      ? await computePlan(
          d,
          {
            loadGeofenceId: areaId,
            materialCode: draft.materialCode as string,
            dumpGeofenceId: dumpId,
            truckIds: draft.truckIds,
          },
          cur,
        )
      : null
  const materialChanged = front.materialCode !== draft.materialCode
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
      }
      if (plan) {
        calibration = toCalibration(plan.base, plan.plan, {
          truckModel: plan.truckModel,
          unitLabel: plan.unit,
          note: CALIBRATION_NOTE,
        })
      }
      await dbUpdateFleet(s, id, {
        name: draft.name,
        materialCode: draft.materialCode as string,
        loadGeofenceId: areaId,
        dumpGeofenceId: dumpId,
        isActive: draft.isActive,
        haulGroup: patch.haulGroup,
        calibration,
        actor,
        at,
      })
      if (materialChanged) await repo.setLoadAreaMaterial(tx, areaId, draft.materialCode as string, at)
      await repo.audit(tx, actor, 'fleet_update', id, { ...patch, routeChanged, loadChanged })
    })
  } catch (e) {
    mapUnique(e, draft.name, front.name)
  }
  await announce(id, draft.isActive, actor, at, [], materialChanged ? areaId : null)
  const before = new Set(cur.truckIds)
  const after = new Set(draft.truckIds)
  const moves = [
    // yang keluar dulu, supaya tempatnya bisa diisi truk baru di fleet yang penuh
    ...cur.truckIds.filter((t) => !after.has(t)).map((unitId) => ({ unitId, fleetId: null })),
    ...draft.truckIds.filter((t) => !before.has(t)).map((unitId) => ({ unitId, fleetId: id })),
    ...(routeChanged && draft.isActive
      ? draft.truckIds.filter((t) => before.has(t)).map((unitId) => ({ unitId, fleetId: id, refresh: true }))
      : []),
  ]
  return { id, ...(await moveTrucks(moves, actor)) }
}

// ------------------------------------------- titik henti area dipindah (Site Editor)

export type AreaFleet = { id: string; name: string; trucks: number; connected: boolean }

/**
 * Fleet aktif yang memakai area ini, dan apakah titik henti `nodeId` (calon baru) masih tersambung lewat road
 * ke titik pasangannya (dua arah). Dicek Site Editor di dalam transaksinya sebelum menyimpan titik henti baru;
 * graf jalan diambil pemanggil sebelum transaksi.
 */
export async function activeFleetsAtArea(
  tx: Tx,
  g: RoadGraph,
  geofenceId: string,
  nodeId: string | null,
): Promise<AreaFleet[]> {
  const fleets = (await repo.fleetRows(tx)).filter(
    (f) => f.isActive && (f.loadGeofenceId === geofenceId || f.dumpGeofenceId === geofenceId),
  )
  return fleets.map((f) => {
    const other = f.loadGeofenceId === geofenceId ? f.dumpNode : f.loadNode
    const connected =
      !!nodeId && !!other && !!routeBetween(g, nodeId, other) && !!routeBetween(g, other, nodeId)
    return { id: f.id, name: f.name, trucks: f.truckIds.length, connected }
  })
}

/** Titik henti sudah tersimpan: rute fleet dihitung ulang lewat jalur simpan Setting fleet (rute, kalibrasi, kabar, perintah truk). */
export async function refreshFleetRoutes(
  fleetIds: string[],
  actor: string,
): Promise<{ updated: string[]; failed: { fleetId: string; reason: string }[] }> {
  const updated: string[] = []
  const failed: { fleetId: string; reason: string }[] = []
  for (const id of fleetIds) {
    try {
      const r = await updateFleet(id, { confirmRouteChange: true }, actor)
      updated.push(id)
      for (const s of r.skipped) failed.push({ fleetId: id, reason: s.reason })
    } catch (e) {
      // titik henti sudah tersimpan: fleet ini dilaporkan, admin menyimpan ulang dari Setting fleet
      if (!(e instanceof AppError)) logger.error({ err: e, fleetId: id }, 'rute fleet gagal dihitung ulang')
      failed.push({
        fleetId: id,
        reason:
          e instanceof AppError
            ? e.message
            : tr('Rute {0} gagal dihitung ulang. Simpan ulang fleet ini dari Setting fleet.', id),
      })
    }
  }
  return { updated, failed }
}

// ------------------------------------------- ganti alat muat (Cari pengganti excavator)

const LOADER_SWAP_NOTE = 'Alat muat pengganti (Cari pengganti): waktu muat dihitung ulang, rute tetap.'

const replaceConflict = (code: string, message: string) => new AppError(409, code, message)

/**
 * Excavator pengganti mengambil alih alat muat fleet aktif: area muat fleet ikut excavator pengganti (area muat
 * lamanya dilepas sementara), kalibrasi waktu muat dihitung ulang, fleet asal (kalau ada) dinonaktifkan dan
 * truknya dapat perintah ke tanpa fleet. Satu transaksi + kunci fleet; worker, simulator, dan layar diberi tahu
 * lewat jalur Setting fleet (`announce`).
 */
export async function replaceFleetLoader(p: {
  fleetId: string
  brokenUnitId: string
  replacementUnitId: string
  breakdownId: number
  donorFleetId: string | null
  actor: string
}): Promise<FleetSaveResult> {
  const d = await loadEditorData()
  const cur = d.fleets.find((f) => f.id === p.fleetId)
  const loader = await repo.loaderSpecs(p.replacementUnitId)
  if (!cur || !loader) throw Errors.notFound('Fleet')
  const donor = p.donorFleetId ? (d.fleets.find((f) => f.id === p.donorFleetId) ?? null) : null
  const cal = cur.calibration
  const specs = await repo.modelSpecs()
  const calibration = loaderSwapCalibration(
    cal,
    {
      passes: loader.specs.passes?.[cal.truck_model] ?? cal.passes_per_truck,
      loaderCycleS: loader.specs.cycle_s ?? 28,
    },
    {
      trucks: cur.truckIds.length,
      payload: d.payloads[cal.truck_model]?.[cur.materialCode] ?? 0,
      truckWorkingLph: specs.get(cal.truck_model)?.fuel?.working_lph ?? 0,
      loaderWorkingLph: loader.specs.fuel?.working_lph ?? 0,
      note: LOADER_SWAP_NOTE,
    },
  )
  const area = cur.loadGeofenceId
  const at = await siteNow()
  let freed: string[] = []
  try {
    await db().begin(async (tx) => {
      const s = tx as unknown as Db
      const now = await repo.lockFleetLoader(tx, cur.id)
      if (!now?.isActive || now.loaderUnitId !== p.brokenUnitId)
        throw replaceConflict(
          'REPLACE_ALREADY',
          tr('Alat muat {0} sudah diganti atau fleet berubah. Muat ulang panel.', cur.name),
        )
      freed = await repo.loadAreasOf(tx, p.replacementUnitId, area)
      await repo.setAreaLoader(tx, freed, null, at)
      // fleet asal dulu: index unik "satu excavator per fleet aktif"
      if (donor) await dbUpdateFleet(s, donor.id, { isActive: false, actor: p.actor, at })
      if (area) await repo.setAreaLoader(tx, [area], p.replacementUnitId, at)
      await dbUpdateFleet(s, cur.id, { loaderUnitId: p.replacementUnitId, calibration, actor: p.actor, at })
      await repo.insertLoaderReplacement(tx, {
        breakdownId: p.breakdownId,
        fleetId: cur.id,
        brokenUnitId: p.brokenUnitId,
        replacementUnitId: p.replacementUnitId,
        donorFleetId: donor?.id ?? null,
        freedAreaIds: freed,
        prevCalibration: cal,
        actor: p.actor,
        at,
      })
      await repo.audit(tx, p.actor, 'fleet_loader_replace', cur.id, {
        breakdownId: p.breakdownId,
        broken: p.brokenUnitId,
        replacement: p.replacementUnitId,
        donorFleetId: donor?.id ?? null,
        freedAreaIds: freed,
      })
    })
  } catch (e) {
    if (isUniqueViolation(e, ['loader_replacement_open_breakdown_key', 'loader_replacement_open_fleet_key']))
      throw replaceConflict(
        'REPLACE_ALREADY',
        tr('Alat muat {0} sudah diganti atau fleet berubah. Muat ulang panel.', cur.name),
      )
    mapUnique(e, cur.name, p.replacementUnitId)
  }
  if (donor) await announce(donor.id, false, p.actor, at, [p.replacementUnitId], null)
  await announce(cur.id, true, p.actor, at, [p.brokenUnitId, p.replacementUnitId], area)
  for (const g of freed) await publishUi({ type: 'site_changed', data: { kind: 'geofence', id: g } })
  const moved = await moveTrucks(
    (donor?.truckIds ?? []).map((unitId) => ({ unitId, fleetId: null })),
    p.actor,
  )
  return { id: cur.id, ...moved }
}

/**
 * Kembalikan excavator asli setelah perbaikan: kebalikan persis `replaceFleetLoader` (alat muat, area muat,
 * kalibrasi lama). Fleet asal pengganti tetap nonaktif (dispatcher mengaktifkan lagi dari papan).
 */
export async function returnFleetLoader(p: {
  replacementId: number
  fleetId: string
  brokenUnitId: string
  replacementUnitId: string
  freedAreaIds: string[]
  prevCalibration: FleetCalibration
  actor: string
}): Promise<{ id: string }> {
  const cur = (await repo.fleetRows()).find((f) => f.id === p.fleetId)
  if (!cur) throw Errors.notFound('Fleet')
  const area = cur.loadGeofenceId
  const at = await siteNow()
  try {
    await db().begin(async (tx) => {
      const s = tx as unknown as Db
      const now = await repo.lockFleetLoader(tx, cur.id)
      if (now?.loaderUnitId !== p.replacementUnitId)
        throw replaceConflict(
          'REPLACE_RETURN_CHANGED',
          tr(
            'Alat muat {0} sudah diubah lewat Setting fleet, jadi {1} tidak dikembalikan otomatis. Atur dari Setting fleet.',
            cur.name,
            p.brokenUnitId,
          ),
        )
      if ((await repo.closeLoaderReplacement(tx, p.replacementId, p.actor, at)) === 0)
        throw replaceConflict(
          'REPLACE_RETURN_CHANGED',
          tr('{0} sudah dikembalikan. Muat ulang papan.', p.brokenUnitId),
        )
      if (area) await repo.setAreaLoader(tx, [area], p.brokenUnitId, at)
      await repo.setAreaLoader(tx, p.freedAreaIds, p.replacementUnitId, at)
      await dbUpdateFleet(s, cur.id, {
        loaderUnitId: p.brokenUnitId,
        calibration: p.prevCalibration,
        actor: p.actor,
        at,
      })
      await repo.audit(tx, p.actor, 'fleet_loader_return', cur.id, {
        broken: p.brokenUnitId,
        replacement: p.replacementUnitId,
      })
    })
  } catch (e) {
    mapUnique(e, cur.name, p.brokenUnitId)
  }
  await announce(cur.id, cur.isActive, p.actor, at, [p.brokenUnitId, p.replacementUnitId], area)
  for (const g of p.freedAreaIds) await publishUi({ type: 'site_changed', data: { kind: 'geofence', id: g } })
  return { id: cur.id }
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
  await announce(id, false, actor, at, [], null)
  return { id }
}

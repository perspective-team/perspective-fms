/**
 * Konteks statis worker dari DB: unit + model, fleet, material, geometri site, aturan.
 * Dimuat saat start dan saat geofence/rules berubah.
 */
import type { Db, GeofenceRow, MaterialRow, RoadNodeRow, RoadSegmentRow } from '@fms/db'
import {
  loadGeofences,
  loadMaterials,
  loadModelPayloads,
  loadRoadNodes,
  loadRoadSegments,
  loadSettings,
  loadSpeedSigns,
} from '@fms/db'
import {
  DEFAULT_INTERPRETER_RULES,
  GeofenceIndex,
  type GeofenceInput,
  type InterpreterRules,
  LocalProjection,
  nominalPayload,
  type PayloadRow,
  prepareRoads,
  primaryWaste,
  SITE_ORIGIN,
  TelemetryInterpreter,
  type XY,
} from '@fms/domain'
import { createLocator, type Locator } from '@fms/domain/location'
import {
  assignRulesInPlace,
  mergeRules,
  type SiteConfig,
  type SiteRules,
  type SiteSettings,
  type UnitClass,
} from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import type { Feature, LineString, MultiPolygon, Point } from 'geojson'

export type UnitInfo = {
  id: string
  cls: UnitClass
  modelId: string
  specs: {
    payload?: Record<string, number>
    payload_source?: 'plm' | 'weighbridge' | 'nominal'
    fuel?: { working_lph: number; idle_lph: number; return_ratio: number }
    /** kapasitas tangki (L), dasar persen level BBM */
    tank_l?: number
  }
  fleetId: string | null
  /** titik buang khusus truk ini (Assign, `fleet_assignment.dump_geofence_id`); null/undefined = titik buang fleet */
  dumpGeofenceId?: string | null
  roster: { A: string | null; B: string | null }
  /** koreksi HM dari control room (`unit.hm_offset`), ditambahkan ke setiap HM telemetri */
  hmOffset?: number
  initialStatus: string
  initialReason: string | null
}

export type FleetInfo = {
  id: string
  name: string
  /** excavator lama (riwayat); fleet dikunci front = null */
  loaderUnitId: string | null
  materialCode: string
  isActive: boolean
  loadGeofenceId: string | null
  dumpGeofenceId: string | null
  calibration: { load_min: number; cycle_time_min_no_queue: number; truck_model: string }
}

export type MaterialInfo = MaterialRow

export type Ctx = {
  cfg: SiteConfig
  proj: LocalProjection
  units: Map<string, UnitInfo>
  fleets: Map<string, FleetInfo>
  materials: Map<string, MaterialInfo>
  /** payload nominal per model + material (tabel model_payload), urut model lalu urutan material */
  payloads: PayloadRow[]
  /** logger worker (diisi main.ts setelah loadContext) untuk peringatan payload belum diisi */
  log?: { warn(obj: object, msg: string): void }
  geofenceRows: GeofenceRow[]
  geofences: GeofenceIndex
  interpreter: TelemetryInterpreter
  locator: Locator
  /** titik simpul jalan (meter lokal), dipakai untuk tujuan perintah `go_to`/`follow_route` */
  nodes: Map<string, XY>
  /** titik buang per geofence dumping bersimpul (Map yang sama dipegang interpreter) */
  dumpPoints: Map<string, XY>
  rules: InterpreterRules
  /** aturan asli site.json (cfg.rules = default + override dari halaman Pengaturan) */
  baseRules: SiteRules
  baseTargets: Record<string, number>
}

export function rulesFrom(cfg: SiteConfig): InterpreterRules {
  return {
    overspeed: cfg.rules.overspeed,
    idle: cfg.rules.idle,
    queue: cfg.rules.queue,
    ritase: cfg.rules.ritase ?? DEFAULT_INTERPRETER_RULES.ritase,
  }
}

function toGeofenceInputs(rows: GeofenceRow[]): GeofenceInput[] {
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    type: g.type,
    speedLimitKmh: g.speedLimitKmh,
    materialCode: g.materialCode,
    loaderUnitId: g.loaderUnitId,
    nodeId: g.nodeId,
    isActive: g.isActive,
    parentId: g.parentId,
    props: g.props,
    geometry: g.geometry,
  }))
}

/** Terapkan override Pengaturan ke cfg yang sedang dipakai (objek aturan diubah di tempat). */
function applyOverrides(
  cfg: SiteConfig,
  base: SiteRules,
  baseTargets: Record<string, number>,
  s: SiteSettings,
) {
  assignRulesInPlace(cfg.rules, mergeRules(base, s.rules))
  cfg.targets.per_shift = { ...baseTargets, ...s.targets }
}

export async function loadContext(sql: Db): Promise<Ctx> {
  // salinan: config dari loader di-cache dan dipakai bersama, jangan diubah langsung
  const site = loadSiteConfig()
  const cfg = structuredClone(site)
  const baseRules = structuredClone(site.rules)
  const baseTargets = { ...site.targets.per_shift }
  applyOverrides(cfg, baseRules, baseTargets, await loadSettings(sql))
  const proj = new LocalProjection(SITE_ORIGIN)
  const [units, fleetRows, materialRows, payloads, geofenceRows, segRows, nodeRows, signs] =
    await Promise.all([
      loadUnits(sql),
      sql<FleetInfo[]>`
      SELECT id, name, loader_unit_id, material_code, is_active, load_geofence_id, dump_geofence_id, calibration
      FROM fleet ORDER BY id`,
      loadMaterials(sql),
      loadModelPayloads(sql),
      loadGeofences(sql),
      loadRoadSegments(sql),
      loadRoadNodes(sql),
      loadSpeedSigns(sql),
    ])

  const geofences = new GeofenceIndex(proj, toGeofenceInputs(geofenceRows))
  const nodePt = new Map<string, XY>()
  fillNodes(proj, nodePt, nodeRows)
  const dumpPoints = new Map<string, XY>()
  rebuildDumpPoints({ geofenceRows, nodes: nodePt, dumpPoints })
  const rules = rulesFrom(cfg)
  const interpreter = new TelemetryInterpreter(proj, geofences, roadsFor(proj, segRows), dumpPoints, rules)
  interpreter.setSpeedSigns(signs)
  const locator = buildLocator(segRows, nodeRows, geofenceRows)

  return {
    cfg,
    proj,
    units,
    fleets: new Map(fleetRows.map((f) => [f.id, f])),
    materials: new Map(materialRows.map((m) => [m.code, m])),
    payloads,
    geofenceRows,
    geofences,
    interpreter,
    locator,
    nodes: nodePt,
    dumpPoints,
    rules,
    baseRules,
    baseTargets,
  }
}

/** Unit aktif + model + fleet + roster. Status awal dari master (units.json > initial) kalau belum ada riwayat. */
async function loadUnits(sql: Db): Promise<Map<string, UnitInfo>> {
  const rows = await sql<
    (Omit<UnitInfo, 'roster' | 'initialStatus' | 'initialReason'> & { a: string | null; b: string | null })[]
  >`
    SELECT u.id, u.class AS cls, u.model_id, m.specs, u.hm_offset::float8 AS hm_offset,
           (SELECT fa.fleet_id FROM fleet_assignment fa WHERE fa.unit_id = u.id AND fa.ended_at IS NULL LIMIT 1) AS fleet_id,
           (SELECT fa.dump_geofence_id FROM fleet_assignment fa WHERE fa.unit_id = u.id AND fa.ended_at IS NULL LIMIT 1) AS dump_geofence_id,
           (SELECT operator_id FROM unit_roster r WHERE r.unit_id = u.id AND r.crew = 'A') AS a,
           (SELECT operator_id FROM unit_roster r WHERE r.unit_id = u.id AND r.crew = 'B') AS b
    FROM unit u JOIN equipment_model m ON m.id = u.model_id
    WHERE u.is_active ORDER BY u.id`
  const { masterFiles } = await import('@fms/shared/master')
  const initial = new Map(masterFiles.units().map((u) => [u.id, u.initial]))
  return new Map(
    rows.map((u) => [
      u.id,
      {
        id: u.id,
        cls: u.cls,
        modelId: u.modelId,
        specs: u.specs,
        fleetId: u.fleetId,
        dumpGeofenceId: u.dumpGeofenceId ?? null,
        roster: { A: u.a, B: u.b },
        hmOffset: u.hmOffset,
        initialStatus: initial.get(u.id)?.status ?? 'operating',
        initialReason: initial.get(u.id)?.reason_code ?? null,
      },
    ]),
  )
}

/**
 * Unit berubah di Master Data (ops `units_changed`): isi ulang Map yang sama (dipegang dispatch dll.).
 * Unit dihapus/nonaktif hilang dari Map, jadi telemetrinya diabaikan seperti saat start.
 */
export async function reloadUnits(sql: Db, ctx: Pick<Ctx, 'units'>): Promise<void> {
  const fresh = await loadUnits(sql)
  ctx.units.clear()
  for (const [id, info] of fresh) ctx.units.set(id, info)
}

/** Batas speed jalan untuk interpreter: cuma ruas aktif. */
function roadsFor(proj: LocalProjection, segRows: RoadSegmentRow[]) {
  return prepareRoads(
    proj,
    segRows
      .filter((s) => s.isActive)
      .map((s) => ({
        id: s.id,
        road: s.roadCode,
        speedLimitKmh: s.speedLimitKmh,
        widthM: s.widthM,
        coordinates: s.geometry.coordinates,
      })),
  )
}

/** Isi ulang titik simpul di Map yang sama (dipegang tujuan perintah dan titik buang). */
function fillNodes(proj: LocalProjection, nodes: Map<string, XY>, nodeRows: RoadNodeRow[]) {
  nodes.clear()
  for (const n of nodeRows) nodes.set(n.id, proj.toXY(n.geometry.coordinates[0], n.geometry.coordinates[1]))
}

/** Jalan berubah di Site Editor (ops `road_changed`): jalan, simpul, locator, titik buang dimuat ulang. */
export async function reloadRoads(sql: Db, ctx: Ctx): Promise<void> {
  const [segRows, nodeRows, signs] = await Promise.all([
    loadRoadSegments(sql),
    loadRoadNodes(sql),
    loadSpeedSigns(sql),
  ])
  ctx.interpreter.setRoads(roadsFor(ctx.proj, segRows))
  ctx.interpreter.setSpeedSigns(signs)
  ctx.locator = buildLocator(segRows, nodeRows, ctx.geofenceRows)
  fillNodes(ctx.proj, ctx.nodes, nodeRows)
  rebuildDumpPoints(ctx)
}

/** Label lokasi + KM HR-01 dari ruas aktif. */
export function buildLocator(
  segRows: RoadSegmentRow[],
  nodeRows: RoadNodeRow[],
  geofenceRows: GeofenceRow[],
) {
  return createLocator({
    segments: segRows
      .filter((s) => s.isActive)
      .map(
        (s): Feature<LineString, never> =>
          ({
            type: 'Feature',
            geometry: s.geometry,
            properties: {
              id: s.id,
              road: s.roadCode,
              road_name: s.roadName,
              from_node: s.fromNode,
              to_node: s.toNode,
              kind: s.kind,
              length_m: s.lengthM,
              speed_limit_kmh: s.speedLimitKmh,
              width_m: s.widthM,
            } as never,
          }) as Feature<LineString, never>,
      ),
    nodes: nodeRows.map(
      (n) =>
        ({
          type: 'Feature',
          geometry: n.geometry,
          properties: { id: n.id, kind: n.kind, name: n.name },
        }) as Feature<Point, { id: string; kind: string; name: string }>,
    ),
    geofences: geofenceRows.map(
      (g) =>
        ({
          type: 'Feature',
          geometry: g.geometry,
          properties: {
            id: g.id,
            type: g.type,
            name: g.name,
            speed_limit_kmh: g.speedLimitKmh,
            active: g.isActive,
          },
        }) as Feature<MultiPolygon, { id: string; type: string; name: string }>,
    ),
  })
}

/**
 * Isi ulang titik buang (geofence dumping yang punya simpul jalan) di Map yang sama,
 * supaya interpreter langsung memakai titik buang baru.
 */
export function rebuildDumpPoints(ctx: Pick<Ctx, 'geofenceRows' | 'nodes' | 'dumpPoints'>): void {
  ctx.dumpPoints.clear()
  for (const g of ctx.geofenceRows) {
    const pt = g.nodeId ? ctx.nodes.get(g.nodeId) : undefined
    if (g.type === 'dumping' && pt) ctx.dumpPoints.set(g.id, pt)
  }
}

/** Muat ulang geofence (editor / skenario peledakan / Setting fleet) tanpa restart. */
export async function reloadGeofences(sql: Db, ctx: Ctx): Promise<void> {
  ctx.geofenceRows = await loadGeofences(sql)
  ctx.geofences.load(toGeofenceInputs(ctx.geofenceRows))
  rebuildDumpPoints(ctx)
}

// pasangan model + material yang sudah diperingatkan (sekali per pasangan, dikosongkan saat material dimuat ulang)
const warnedPayload = new WeakMap<Ctx, Set<string>>()

/** Muat ulang material + payload per model (tab Material di Master Data) tanpa restart. */
export async function reloadMaterials(sql: Db, ctx: Ctx): Promise<void> {
  const [materials, payloads] = await Promise.all([loadMaterials(sql), loadModelPayloads(sql)])
  ctx.materials = new Map(materials.map((m) => [m.code, m]))
  ctx.payloads = payloads
  warnedPayload.delete(ctx)
}

/**
 * Payload nominal model + material. Pasangan belum diisi: payload pertama model (tidak pernah 0 kalau
 * model punya payload), dicatat peringatan sekali per pasangan.
 */
export function payloadFor(ctx: Ctx, modelId: string, materialCode: string): number {
  const r = nominalPayload(ctx.payloads, modelId, materialCode)
  if (r.source !== 'exact') {
    const key = `${modelId}|${materialCode}`
    let seen = warnedPayload.get(ctx)
    if (!seen) {
      seen = new Set()
      warnedPayload.set(ctx, seen)
    }
    if (!seen.has(key)) {
      seen.add(key)
      ctx.log?.warn({ modelId, materialCode, source: r.source }, 'payload model + material belum diisi')
    }
  }
  return r.payload
}

/** Material ritase tanpa material fleet: waste aktif utama, kalau tidak ada material pertama urut sort. */
export function defaultMaterialCode(ctx: Ctx): string {
  const list = [...ctx.materials.values()]
  const waste = primaryWaste(list)
  if (waste) return waste.code
  return list.sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code))[0]?.code ?? 'OB'
}

/** Muat ulang aturan & target dari halaman Pengaturan tanpa restart. Detector langsung pakai angka baru. */
export async function reloadRules(sql: Db, ctx: Ctx): Promise<void> {
  applyOverrides(ctx.cfg, ctx.baseRules, ctx.baseTargets, await loadSettings(sql))
}

/**
 * Data statis dunia simulasi: graf jalan, rute, model alat, unit, operator, geofence, plus data fleet
 * (dari database lewat `fleet-source.ts`, atau file lewat `fleetWorldFromFiles`).
 */
import {
  type EdgeInput,
  GeofenceIndex,
  type GeofenceInput,
  LocalProjection,
  type NodeInput,
  type Path,
  RoadGraph,
  repairEdgeRefs,
  SITE_ORIGIN,
  type SpeedSign,
  type XY,
} from '@fms/domain'
import type { FleetRouteDef, FleetWorldData, SimFleetDef, SimRoadData, SiteConfig } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import {
  type BreakdownCategory,
  type EquipmentModel,
  masterFiles,
  type OperatorMaster,
  type RouteMaster,
  siteFiles,
  type UnitMaster,
} from '@fms/shared/master'
import { fleetWorldFromFiles } from './fleet-files'

type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }

export type World = {
  cfg: SiteConfig
  proj: LocalProjection
  /** graf jalan: file, atau DB (`FleetWorldData.roads`) dan diganti saat `roads_changed` */
  graph: RoadGraph
  geofences: GeofenceIndex
  models: Map<string, EquipmentModel>
  units: UnitMaster[]
  operators: Map<string, OperatorMaster>
  fleets: SimFleetDef[]
  /** dump truck -> fleet assignment terbuka */
  assignments: Record<string, string | null>
  /** dump truck -> simpul titik buang khusus (Assign), dibaca saat start */
  dumpOverrides: Record<string, string>
  routes: Map<string, RouteMaster>
  breakdownCategories: BreakdownCategory[]
  /** payload model untuk material: data fleet, lalu payload model di file, lalu payload pertama, lalu 20 */
  payload(modelId: string, material: string): number
  /** ganti data fleet (rute fleet ditimpa, cache path rute yang berubah dibuang) */
  setFleetData(d: FleetWorldData): string[]
  /** rambu batas speed aktif (dari `SimRoadData.signs`, baca saja) */
  speedSigns: SpeedSign[]
  /** ganti graf jalan; rute yang putus disambung (`repairEdgeRefs`), ID rute yang tidak bisa disambung dikembalikan */
  setRoads(r: SimRoadData): string[]
  /** cache path per id */
  path(id: string): Path
  routePath(from: string, to: string): Path
  nodePt(id: string): XY
}

function routeMaster(fleetId: string, kind: 'haul' | 'return', r: FleetRouteDef): RouteMaster {
  return {
    id: r.id,
    fleet: fleetId,
    kind,
    name: r.id,
    from_node: r.fromNode,
    to_node: r.toNode,
    nodes: [],
    edges: r.edges,
    length_m: r.lengthM,
  }
}

const edgeKey = (r: RouteMaster) => r.edges.map((e) => `${e.edge}:${e.dir}`).join(',')
const sameRoute = (a: RouteMaster, b: RouteMaster) =>
  a.from_node === b.from_node && a.to_node === b.to_node && edgeKey(a) === edgeKey(b)

/** Geofence dari `data/site/geofences.geojson` (tanpa kotak destination: itu dibuat DB). */
export function geofenceInputsFromFiles(): GeofenceInput[] {
  return (siteFiles.geofences().features as Feature[]).map((f) => {
    const p = f.properties
    return {
      id: p.id as string,
      name: p.name as string,
      type: p.type as GeofenceInput['type'],
      speedLimitKmh: (p.speed_limit_kmh as number) ?? null,
      materialCode: (p.material as string) ?? null,
      loaderUnitId: (p.loader_unit_id as string) ?? null,
      nodeId: (p.node as string) ?? null,
      isActive: (p.active as boolean) ?? true,
      props: p,
      geometry: f.geometry as GeofenceInput['geometry'],
    }
  })
}

/**
 * Kotak destination tiruan untuk cek jalur berpasangan: cincin 48 titik (luar radius area + 80 m, lubang
 * radius area) di sekitar simpul tiap area front/processor.
 * shortcut: fixture tes, bukan fms_destination_box; cincin juga menutup jalan lain di sekitar area.
 */
export function ringDestinations(world: World, inputs: GeofenceInput[]): GeofenceInput[] {
  const circle = (c: XY, r: number) =>
    Array.from({ length: 49 }, (_, i) => {
      const a = (2 * Math.PI * (i % 48)) / 48
      return world.proj.toLonLat(c.x + r * Math.cos(a), c.y + r * Math.sin(a))
    })
  return inputs.flatMap((g) => {
    const r = g.props?.radius_m
    if ((g.type !== 'loading' && g.type !== 'dumping') || !g.nodeId || typeof r !== 'number') return []
    const c = world.nodePt(g.nodeId)
    return [
      {
        id: `GF-DS-${g.id.slice(3)}`,
        name: `Destination ${g.name}`,
        type: 'destination' as const,
        parentId: g.id,
        speedLimitKmh: null,
        materialCode: null,
        loaderUnitId: null,
        nodeId: null,
        isActive: true,
        geometry: { type: 'Polygon' as const, coordinates: [circle(c, r + 80), circle(c, r).reverse()] },
      },
    ]
  })
}

export function loadWorld(fleetData: FleetWorldData = fleetWorldFromFiles()): World {
  const cfg = loadSiteConfig()
  const proj = new LocalProjection(SITE_ORIGIN)
  const edges: EdgeInput[] = (siteFiles.roadNetwork().features as Feature[]).map((f) => ({
    ...(f.properties as Omit<EdgeInput, 'coordinates'>),
    coordinates: f.geometry.coordinates as [number, number][],
  }))
  const nodes: NodeInput[] = (siteFiles.roadNodes().features as Feature[]).map((f) => ({
    ...(f.properties as Omit<NodeInput, 'coordinates'>),
    coordinates: f.geometry.coordinates as [number, number],
  }))
  const graph = new RoadGraph(edges, nodes, proj)
  const geofences = new GeofenceIndex(proj, geofenceInputsFromFiles())
  const routes = new Map(siteFiles.routes().map((r) => [r.id, r]))
  const ops = masterFiles.operators()
  const models = new Map(masterFiles.equipmentModels().map((m) => [m.id, m]))
  const cache = new Map<string, Path>()
  let payloads: Record<string, Record<string, number>> = {}

  const world: World = {
    cfg,
    proj,
    graph,
    geofences,
    models,
    units: masterFiles.units(),
    operators: new Map([...ops.operators, ...ops.staff].map((o) => [o.id, o])),
    fleets: [],
    assignments: {},
    dumpOverrides: {},
    routes,
    breakdownCategories: masterFiles.breakdownCategories(),
    speedSigns: [],
    payload(modelId, material) {
      const fromData = payloads[modelId]?.[material]
      if (fromData !== undefined) return fromData
      const m = models.get(modelId)?.payload ?? {}
      return m[material] ?? Object.values(m)[0] ?? 20
    },
    setRoads(r) {
      const sig = (g: RoadGraph) => {
        const m = new Map<string, string>()
        for (const e of g.edges.values()) {
          const { pts: _p, lengthM: _l, ...input } = e
          m.set(e.id, JSON.stringify(input))
        }
        return m
      }
      const before = sig(world.graph)
      world.graph = new RoadGraph(r.edges, r.nodes, proj)
      world.speedSigns = r.signs ?? []
      const after = sig(world.graph)
      // path tersimpan yang lewat ruas berubah dibuang; Dijkstra (`a>b`) selalu dihitung ulang
      for (const [id, p] of cache) {
        if (id.includes('>') || p.edges.some((e) => before.get(e.edge) !== after.get(e.edge)))
          cache.delete(id)
      }
      // rute yang putus (ruas dipecah) disambung lagi lewat potongan barunya; yang tidak bisa dibuang
      const dropped: string[] = []
      for (const [id, rt] of routes) {
        const edges = repairEdgeRefs(world.graph, rt.edges, rt.from_node, rt.to_node)
        if (!edges) {
          routes.delete(id)
          cache.delete(id)
          dropped.push(id)
        } else if (edgeKey({ ...rt, edges }) !== edgeKey(rt)) {
          routes.set(id, { ...rt, edges })
          cache.delete(id)
        }
      }
      return dropped
    },
    setFleetData(d) {
      const dropped = d.roads ? world.setRoads(d.roads) : []
      const keep = new Set<string>()
      for (const f of d.fleets) {
        for (const [kind, r] of [
          ['haul', f.haul],
          ['return', f.ret],
        ] as const) {
          const next = routeMaster(f.id, kind, r)
          const prev = routes.get(r.id)
          if (!prev || !sameRoute(prev, next)) {
            routes.set(r.id, next)
            cache.delete(r.id)
          }
          keep.add(r.id)
        }
      }
      // rute fleet yang fleetnya sudah tidak ada ikut dibuang; rute non-fleet dari routes.json tetap
      for (const [id, r] of routes) {
        if (r.fleet !== null && (r.kind === 'haul' || r.kind === 'return') && !keep.has(id)) {
          routes.delete(id)
          cache.delete(id)
        }
      }
      world.fleets = d.fleets
      world.assignments = d.assignments
      world.dumpOverrides = d.dumpOverrides ?? {}
      payloads = d.payloads
      // rute fleet yang putus lalu diganti data fleet dari DB tidak dihitung dibuang
      return dropped.filter((id) => !routes.has(id))
    },
    path(id) {
      let p = cache.get(id)
      if (!p) {
        const r = routes.get(id)
        if (r) p = world.graph.buildPath(r.id, r.edges, r.from_node, r.to_node)
        else {
          const [from, to] = id.split('>')
          const built = from && to ? world.graph.route(from, to, id) : null
          if (!built) throw new Error(`Rute ${id} tidak bisa dibangun`)
          p = built
        }
        cache.set(id, p)
      }
      return p
    },
    routePath(from, to) {
      // pakai rute siap pakai kalau ada, selain itu Dijkstra
      for (const r of routes.values()) if (r.from_node === from && r.to_node === to) return world.path(r.id)
      return world.path(`${from}>${to}`)
    },
    nodePt(id) {
      const n = world.graph.nodes.get(id)
      if (!n) throw new Error(`Node ${id} tidak ada`)
      return n.pt
    },
  }
  world.setFleetData(fleetData)
  return world
}

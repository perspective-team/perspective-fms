/**
 * Data statis dunia simulasi: graf jalan, rute, model alat, unit, operator, fleet, geofence.
 * Dibaca dari folder data/ (simulator berperan sebagai perangkat di unit, bukan pemakai DB).
 */
import {
  type EdgeInput,
  GeofenceIndex,
  type GeofenceInput,
  LocalProjection,
  type NodeInput,
  type Path,
  RoadGraph,
  SITE_ORIGIN,
  type XY,
} from '@fms/domain'
import type { SiteConfig } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import {
  type BreakdownCategory,
  type EquipmentModel,
  type FleetMaster,
  masterFiles,
  type OperatorMaster,
  type RouteMaster,
  siteFiles,
  type UnitMaster,
} from '@fms/shared/master'

type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }

export type World = {
  cfg: SiteConfig
  proj: LocalProjection
  graph: RoadGraph
  geofences: GeofenceIndex
  models: Map<string, EquipmentModel>
  units: UnitMaster[]
  operators: Map<string, OperatorMaster>
  fleets: FleetMaster[]
  routes: Map<string, RouteMaster>
  breakdownCategories: BreakdownCategory[]
  /** cache path per id */
  path(id: string): Path
  routePath(from: string, to: string): Path
  nodePt(id: string): XY
}

export function loadWorld(): World {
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
  const gfInputs: GeofenceInput[] = (siteFiles.geofences().features as Feature[]).map((f) => {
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
      geometry: f.geometry as GeofenceInput['geometry'],
    }
  })
  const geofences = new GeofenceIndex(proj, gfInputs)
  const routes = new Map(siteFiles.routes().map((r) => [r.id, r]))
  const ops = masterFiles.operators()
  const cache = new Map<string, Path>()

  const world: World = {
    cfg,
    proj,
    graph,
    geofences,
    models: new Map(masterFiles.equipmentModels().map((m) => [m.id, m])),
    units: masterFiles.units(),
    operators: new Map([...ops.operators, ...ops.staff].map((o) => [o.id, o])),
    fleets: masterFiles.fleets(),
    routes,
    breakdownCategories: masterFiles.breakdownCategories(),
    path(id) {
      let p = cache.get(id)
      if (!p) {
        const r = routes.get(id)
        if (r) p = graph.buildPath(r.id, r.edges, r.from_node, r.to_node)
        else {
          const [from, to] = id.split('>')
          const built = from && to ? graph.route(from, to, id) : null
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
      const n = graph.nodes.get(id)
      if (!n) throw new Error(`Node ${id} tidak ada`)
      return n.pt
    },
  }
  return world
}

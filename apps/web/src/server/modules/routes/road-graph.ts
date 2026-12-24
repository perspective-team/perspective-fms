import 'server-only'
import { loadRoadNodes, loadRoadSegments, roadNetworkKey } from '@fms/db'
import { type EdgeRef, RoadGraph } from '@fms/domain'
import { db, type Tx } from '../../db'
import { perSite } from '../../site-context'

/** Graf jalan dari DB (semua ruas; ruas nonaktif tetap di `edges` tapi tidak dipakai Dijkstra). */
export async function buildRoadGraph(sql: ReturnType<typeof db> | Tx): Promise<RoadGraph> {
  const [segs, nodes] = await Promise.all([loadRoadSegments(sql), loadRoadNodes(sql)])
  return new RoadGraph(
    segs.map((s) => ({
      id: s.id,
      road: s.roadCode,
      road_name: s.roadName,
      from_node: s.fromNode,
      to_node: s.toNode,
      kind: s.kind,
      length_m: s.lengthM,
      speed_limit_kmh: s.speedLimitKmh,
      grade_pct: s.gradePct,
      two_way: s.twoWay,
      active: s.isActive,
      coordinates: s.geometry.coordinates as [number, number][],
    })),
    nodes.map((n) => ({ id: n.id, kind: n.kind, name: n.name, coordinates: n.geometry.coordinates })),
  )
}

/** Instance web lain juga mengubah jalan (#36): sidik jari tabel jalan dicek paling lama tiap 5 detik. */
const CHECK_MS = 5_000
// cache per site; Site Editor di proses ini memanggil resetRoadGraph() supaya langsung, tanpa tunggu 5 detik
const slotOf = perSite('road-graph', () => ({
  cache: null as { key: string; at: number; graph: Promise<RoadGraph> } | null,
}))

/** Graf jalan dari DB (cache per site). Dipakai rute custom, Setting fleet, dispatch, dan Cari pengganti. */
export async function roadGraph(): Promise<RoadGraph> {
  const slot = slotOf()
  if (slot.cache && Date.now() - slot.cache.at < CHECK_MS) return slot.cache.graph
  const key = await roadNetworkKey(db())
  if (slot.cache?.key === key) {
    slot.cache.at = Date.now()
    return slot.cache.graph
  }
  const graph = buildRoadGraph(db())
  slot.cache = { key, at: Date.now(), graph }
  graph.catch(() => {
    if (slot.cache?.graph === graph) slot.cache = null
  })
  return graph
}

/** Jalan berubah: graf dibangun ulang saat dipakai berikutnya. */
export function resetRoadGraph(): void {
  slotOf().cache = null
}

export type RouteBetween = {
  edges: EdgeRef[]
  nodeIds: string[]
  /** jumlah `length_m` ruas, dibulatkan 0,1 m */
  lengthM: number
  coordinates: [number, number][]
}

/** Rute terpendek antar dua simpul. null kalau simpul tidak ada di graf, sama, atau tidak tersambung. */
export function routeBetween(g: RoadGraph, from: string, to: string): RouteBetween | null {
  if (from === to || !g.nodes.has(from) || !g.nodes.has(to)) return null
  const edges = g.shortestEdges(from, to)
  if (!edges || edges.length === 0) return null
  const p = g.buildPath(`${from}>${to}`, edges, from, to)
  const lengthM = Math.round(edges.reduce((s, e) => s + (g.edges.get(e.edge)?.length_m ?? 0), 0) * 10) / 10
  const coordinates = p.pts.map((xy) => {
    const [lon, lat] = g.proj.toLonLat(xy.x, xy.y)
    return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7] as [number, number]
  })
  return { edges, nodeIds: g.nodeSequence(edges, from), lengthM, coordinates }
}

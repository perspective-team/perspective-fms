import 'server-only'
import { loadRoadNodes, loadRoadSegments } from '@fms/db'
import { type EdgeRef, RoadGraph } from '@fms/domain'
import { db, type Tx } from '../../db'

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

// cache per proses; Site Editor memanggil resetRoadGraph() setiap jalan berubah
let graphP: Promise<RoadGraph> | null = null

/** Graf jalan dari DB (cache per proses). Dipakai rute custom, Setting fleet, dispatch, dan Cari pengganti. */
export function roadGraph(): Promise<RoadGraph> {
  graphP ??= buildRoadGraph(db())
  graphP.catch(() => {
    graphP = null
  })
  return graphP
}

/** Jalan berubah: graf dibangun ulang saat dipakai berikutnya. */
export function resetRoadGraph(): void {
  graphP = null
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

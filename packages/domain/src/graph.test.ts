import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type EdgeInput, edgeAt, type NodeInput, type Path, pointAt, RoadGraph } from './graph'

const dir = fileURLToPath(new URL('../../../data/site/', import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(dir + f, 'utf8'))
type F = { properties: Record<string, unknown>; geometry: { coordinates: unknown } }
const edges: EdgeInput[] = (read('road-network.geojson').features as F[]).map((f) => ({
  ...(f.properties as Omit<EdgeInput, 'coordinates'>),
  coordinates: f.geometry.coordinates as [number, number][],
}))
const nodes: NodeInput[] = (read('road-nodes.geojson').features as F[]).map((f) => ({
  ...(f.properties as Omit<NodeInput, 'coordinates'>),
  coordinates: f.geometry.coordinates as [number, number],
}))
const routes = read('routes.json').routes as {
  id: string
  from_node: string
  to_node: string
  edges: { edge: string; dir: 'forward' | 'reverse' }[]
  length_m: number
}[]

const g = new RoadGraph(edges, nodes)

describe('RoadGraph', () => {
  it('panjang path rute siap pakai cocok dengan routes.json (+-1%)', () => {
    for (const r of routes) {
      const p = g.buildPath(r.id, r.edges, r.from_node, r.to_node)
      expect(Math.abs(p.lengthM - r.length_m) / r.length_m).toBeLessThan(0.01)
    }
  })

  it('Dijkstra menemukan rute tiap pasangan rute fleet', () => {
    for (const r of routes) {
      const p = g.route(r.from_node, r.to_node)
      expect(p).not.toBeNull()
      // rute terpendek tidak lebih panjang 20% dari rute siap pakai
      expect((p?.lengthM ?? 0) / r.length_m).toBeLessThan(1.2)
    }
  })

  it('pointAt: awal & akhir path di node, grade terbalik saat arah reverse', () => {
    const r = routes.find((x) => x.id === 'R-F1-HAUL')
    if (!r) throw new Error('rute tidak ada')
    const p = g.buildPath(r.id, r.edges, r.from_node, r.to_node)
    const start = pointAt(p, 0)
    const lp = g.nodes.get('LP01')?.pt
    expect(Math.hypot(start.x - (lp?.x ?? 0), start.y - (lp?.y ?? 0))).toBeLessThan(1)
    // keluar pit: E10 reverse = nanjak
    expect(start.seg.gradePct).toBeGreaterThan(0)
    const mid = pointAt(p, p.lengthM / 2)
    expect(mid.headingDeg).toBeGreaterThanOrEqual(0)
    expect(mid.headingDeg).toBeLessThan(360)
  })

  it('offset lajur kiri menggeser posisi 6 m', () => {
    const r = routes[0]
    if (!r) throw new Error('rute kosong')
    const p = g.buildPath(r.id, r.edges, r.from_node, r.to_node)
    const a = pointAt(p, 100)
    const b = pointAt(p, 100, 6)
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(6, 3)
  })

  it('routeVia: lewat waypoint, urutan node nyambung, tidak lebih pendek dari rute langsung', () => {
    const direct = g.route('ROM', 'WS')
    const via = g.routeVia(['ROM', 'J2', 'WS'])
    expect(direct).not.toBeNull()
    expect(via).not.toBeNull()
    expect(via?.lengthM ?? 0).toBeGreaterThanOrEqual((direct?.lengthM ?? 0) - 1)
    const seq = g.nodeSequence(via?.edges ?? [], 'ROM')
    expect(seq[0]).toBe('ROM')
    expect(seq).toContain('J2')
    expect(seq[seq.length - 1]).toBe('WS')
  })

  it('ruas nonaktif tetap di edges tapi tidak dipakai Dijkstra', () => {
    const gi = new RoadGraph(
      edges.map((e) => (e.id === 'E18' ? { ...e, active: false } : e)),
      nodes,
    )
    expect(gi.edges.has('E18')).toBe(true)
    expect(gi.shortestEdges('J1', 'WS')?.some((r) => r.edge === 'E18') ?? false).toBe(false)
    expect(gi.buildPath('x', [{ edge: 'E18', dir: 'forward' }], 'J1', 'WS').lengthM).toBeGreaterThan(0)
  })

  it('routeVia: node tidak dikenal atau kurang dari 2 titik = null', () => {
    expect(g.routeVia(['ROM'])).toBeNull()
    expect(g.routeVia(['ROM', 'TIDAK_ADA'])).toBeNull()
  })
})

describe('edgeAt', () => {
  const p = g.buildPath(
    't',
    [
      { edge: 'E04', dir: 'forward' },
      { edge: 'E05', dir: 'reverse' },
    ],
    'X',
    'Y',
  )
  const lenE04 = g.edges.get('E04')?.lengthM ?? 0
  const lenE05 = g.edges.get('E05')?.lengthM ?? 0

  it('edge pertama searah: offset dari from_node', () => {
    const r = edgeAt(g, p, 10)
    expect(r?.edgeId).toBe('E04')
    expect(r?.dir).toBe('forward')
    expect(r?.offsetM ?? 0).toBeCloseTo(10, 2)
  })

  it('edge kedua berlawanan: offset dihitung dari from_node edge itu', () => {
    const r = edgeAt(g, p, lenE04 + 10)
    expect(r?.edgeId).toBe('E05')
    expect(r?.dir).toBe('reverse')
    expect(r?.offsetM ?? 0).toBeCloseTo(lenE05 - 10, 2)
  })

  it('path tanpa edge = null', () => {
    const straight: Path = { ...p, edges: [] }
    expect(edgeAt(g, straight, 5)).toBeNull()
  })
})

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { alongRoute, CHAIN_GAP_M, maneuverCalls } from './along'
import { LocalProjection, SITE_ORIGIN } from './geo'
import {
  type EdgeInput,
  edgeAt,
  type NodeInput,
  type Path,
  pointAt,
  RoadGraph,
  type RouteStep,
  routeManeuvers,
} from './graph'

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

describe('routeManeuvers', () => {
  const proj = new LocalProjection(SITE_ORIGIN)
  const ll = (x: number, y: number) => proj.toLonLat(x, y) as [number, number]
  const node = (id: string, x: number, y: number): NodeInput => ({
    id,
    kind: 'junction',
    name: id,
    coordinates: ll(x, y),
  })
  const edge = (
    id: string,
    road: string,
    a: [string, number, number],
    b: [string, number, number],
    active = true,
  ): EdgeInput => ({
    id,
    road,
    road_name: road,
    from_node: a[0],
    to_node: b[0],
    kind: 'haul',
    length_m: Math.hypot(b[1] - a[1], b[2] - a[2]),
    speed_limit_kmh: 30,
    grade_pct: 0,
    active,
    coordinates: [ll(a[1], a[2]), ll(b[1], b[2])],
  })
  const A: [string, number, number] = ['A', 0, 0]
  const J: [string, number, number] = ['J', 0, 200]
  const B: [string, number, number] = ['B', 0, 400]
  const L: [string, number, number] = ['L', -200, 200]
  const R: [string, number, number] = ['R', 200, 200]
  const S: [string, number, number] = ['S', 0, 190]
  const nodesT = [A, J, B, L, R, S].map(([id, x, y]) => node(id, x, y))
  const graph = (active = true) =>
    new RoadGraph(
      [
        edge('AJ', 'HR-01', A, J),
        edge('JB', 'HR-01', J, B),
        edge('JL', 'HR-02', J, L, active),
        edge('JR', 'HR-03', J, R, active),
      ],
      nodesT,
    )
  const f = (e: string) => ({ edge: e, dir: 'forward' as const })

  it('belok kiri', () => {
    const s = routeManeuvers(graph(), [f('AJ'), f('JL')], 'A')
    expect(s.map((x) => x.kind)).toEqual(['left', 'arrive'])
    expect(s[0]?.road).toBe('HR-02')
    expect(s[0]?.atM).toBeCloseTo(200, 0)
    expect(s[1]?.atM).toBeCloseTo(400, 0)
    expect(s[1]?.lon).toBeCloseTo(ll(-200, 200)[0], 6)
  })

  it('belok kanan', () => {
    const s = routeManeuvers(graph(), [f('AJ'), f('JR')], 'A')
    expect(s.map((x) => [x.kind, x.road])).toEqual([
      ['right', 'HR-03'],
      ['arrive', 'HR-03'],
    ])
  })

  it('lurus jalan sama tidak jadi langkah', () => {
    expect(routeManeuvers(graph(), [f('AJ'), f('JB')], 'A').map((x) => x.kind)).toEqual(['arrive'])
  })

  it('lurus ke jalan lain jadi langkah', () => {
    const g2 = new RoadGraph(
      [edge('AJ', 'HR-01', A, J), edge('JB', 'HR-09', J, B), edge('JL', 'HR-02', J, L)],
      nodesT,
    )
    expect(routeManeuvers(g2, [f('AJ'), f('JB')], 'A').map((x) => [x.kind, x.road])).toEqual([
      ['straight', 'HR-09'],
      ['arrive', 'HR-09'],
    ])
  })

  it('cabang Y: ambil kiri / kanan, juga saat kode jalan tetap', () => {
    // cabang kiri ~30 derajat, cabang kanan ~30 derajat
    const FL: [string, number, number] = ['FL', -100, 373]
    const FR: [string, number, number] = ['FR', 100, 373]
    const nodesY = [...nodesT, node('FL', -100, 373), node('FR', 100, 373)]
    const y2 = new RoadGraph(
      [edge('AJ', 'HR-01', A, J), edge('JB', 'HR-01', J, B), edge('JFL', 'HR-02', J, FL)],
      nodesY,
    )
    expect(routeManeuvers(y2, [f('AJ'), f('JFL')], 'A').map((x) => [x.kind, x.road, x.from])).toEqual([
      ['keep_left', 'HR-02', 'HR-01'],
      ['arrive', 'HR-02', 'HR-02'],
    ])
    expect(routeManeuvers(y2, [f('AJ'), f('JB')], 'A').map((x) => [x.kind, x.road, x.from])).toEqual([
      ['keep_right', 'HR-01', 'HR-01'],
      ['arrive', 'HR-01', 'HR-01'],
    ])
    // tiga cabang ke depan: yang tengah bukan "ambil", jalan sama = tanpa langkah
    const y3 = new RoadGraph(
      [
        edge('AJ', 'HR-01', A, J),
        edge('JB', 'HR-01', J, B),
        edge('JFL', 'HR-02', J, FL),
        edge('JFR', 'HR-03', J, FR),
      ],
      nodesY,
    )
    expect(routeManeuvers(y3, [f('AJ'), f('JB')], 'A').map((x) => x.kind)).toEqual(['arrive'])
    expect(routeManeuvers(y3, [f('AJ'), f('JFR')], 'A').map((x) => x.kind)).toEqual(['keep_right', 'arrive'])
    // simpang + biasa (kiri/kanan 90 derajat) tetap bukan cabang
    expect(routeManeuvers(graph(), [f('AJ'), f('JB')], 'A').map((x) => x.kind)).toEqual(['arrive'])
  })

  it('simpul 2 ruas bukan simpang', () => {
    expect(routeManeuvers(graph(false), [f('AJ'), f('JB')], 'A').map((x) => x.kind)).toEqual(['arrive'])
    const bend = new RoadGraph([edge('AJ', 'HR-01', A, J), edge('JL', 'HR-01', J, L)], nodesT)
    expect(routeManeuvers(bend, [f('AJ'), f('JL')], 'A').map((x) => x.kind)).toEqual(['arrive'])
  })

  it('simpang dekat awal rute', () => {
    const g2 = new RoadGraph(
      [
        edge('SJ', 'HR-01', S, J),
        edge('JB', 'HR-01', J, B),
        edge('JL', 'HR-02', J, L),
        edge('JR', 'HR-03', J, R),
      ],
      nodesT,
    )
    const s = routeManeuvers(g2, [f('SJ'), f('JL')], 'S')
    expect(s.map((x) => x.kind)).toEqual(['left', 'arrive'])
    expect(s[0]?.atM).toBeCloseTo(10, 0)
  })

  it('ruas tidak dikenal', () => {
    expect(routeManeuvers(graph(), [f('AJ'), f('XX')], 'A')).toEqual([])
    expect(routeManeuvers(graph(), [], 'A')).toEqual([])
  })

  it('rute fleet data site: langkah terurut, berakhir tiba', () => {
    for (const r of routes) {
      const s = routeManeuvers(g, r.edges, r.from_node)
      expect(s.at(-1)?.kind).toBe('arrive')
      for (let i = 1; i < s.length; i++)
        expect((s[i] as RouteStep).atM).toBeGreaterThan((s[i - 1] as RouteStep).atM)
    }
  })

  // ~1 s sendirian; batas longgar karena suite penuh jalan paralel
  it('perjalanan haul penuh: 300/100/sekarang sekali per simpang', { timeout: 30_000 }, () => {
    let turns = 0
    for (const r of routes) {
      const steps = routeManeuvers(g, r.edges, r.from_node)
      const path = g.buildPath(r.id, r.edges, r.from_node, r.to_node)
      const coords = path.pts.map((p) => g.proj.toLonLat(p.x, p.y) as [number, number])
      const done = new Set<string>()
      const calls: string[] = []
      // truk ~30 km/jam, posisi 1 Hz, 3 m dari sumbu jalan
      for (let d = 0; d <= path.lengthM; d += 8) {
        const p = pointAt(path, d, 3)
        const [lon, lat] = g.proj.toLonLat(p.x, p.y)
        const at = alongRoute(coords, lon, lat)
        if (at) for (const c of maneuverCalls(steps, at.atM, done)) calls.push(`${c.index}:${c.stage}`)
      }
      expect(new Set(calls).size).toBe(calls.length)
      steps.forEach((s, i) => {
        const all = calls.filter((c) => c.startsWith(`${i}:`)).map((c) => c.split(':')[1])
        const mine = all.filter((st) => st !== 'straight')
        const prev = steps[i - 1]
        const label = `${r.id} langkah ${i}`
        // rapat di belakang langkah lain: sudah disebut lewat "lalu ...", cuma "sekarang"
        if (prev && s.atM - prev.atM < CHAIN_GAP_M) expect(mine, label).toEqual(['now'])
        else if (s.atM >= 300 && !all.includes('straight'))
          expect(mine, label).toEqual(['far', 'near', 'now'])
        else expect(mine.at(-1), label).toBe('now')
      })
      turns += steps.length - 1
    }
    expect(turns).toBeGreaterThan(0)
  })
})

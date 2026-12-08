import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { dist, LocalProjection, SITE_ORIGIN } from './geo'
import { type EdgeInput, type EdgeRef, type NodeInput, RoadGraph } from './graph'
import { cutOffBy, repairEdgeRefs, snapEndpoint, splitEdgeRefs, splitLineAt, warpLineEnd } from './road-edit'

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
const proj = new LocalProjection(SITE_ORIGIN)
const g = new RoadGraph(edges, nodes)
const e05 = edges.find((e) => e.id === 'E05') as EdgeInput
const e05Len = g.edges.get('E05')?.lengthM ?? 0

function midOf(id: string, sideM: number): [number, number] {
  const e = g.edges.get(id)
  if (!e) throw new Error(id)
  // titik tengah panjang + geser tegak lurus
  let acc = 0
  for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1]
    const b = e.pts[i]
    if (!a || !b) continue
    const l = dist(a, b)
    if (acc + l >= e.lengthM / 2) {
      const t = (e.lengthM / 2 - acc) / l
      const nx = -(b.y - a.y) / l
      const ny = (b.x - a.x) / l
      return proj.toLonLat(a.x + (b.x - a.x) * t + nx * sideM, a.y + (b.y - a.y) * t + ny * sideM)
    }
    acc += l
  }
  throw new Error('no mid')
}

function splitGraph(): RoadGraph {
  const [a, b] = splitLineAt(e05.coordinates, e05Len / 2)
  const cut = a[a.length - 1] as [number, number]
  return new RoadGraph(
    [
      ...edges.filter((e) => e.id !== 'E05'),
      { ...e05, to_node: 'N-001', coordinates: a },
      { ...e05, id: 'E-001', from_node: 'N-001', coordinates: b },
    ],
    [...nodes, { id: 'N-001', kind: 'junction', name: 'Simpang', coordinates: cut }],
  )
}

describe('snapEndpoint', () => {
  it('simpul menang walau ada ruas dalam 25 m', () => {
    const j3 = nodes.find((n) => n.id === 'J3')?.coordinates as [number, number]
    const s = snapEndpoint(g, j3)
    expect(s.kind).toBe('node')
    if (s.kind === 'node') expect(s.nodeId).toBe('J3')
  })

  it('tengah E05 geser 10 m = ruas E05 dengan atM sekitar setengah panjang', () => {
    const s = snapEndpoint(g, midOf('E05', 10))
    expect(s.kind).toBe('segment')
    if (s.kind === 'segment') {
      expect(s.edgeId).toBe('E05')
      expect(Math.abs(s.atM - e05Len / 2)).toBeLessThan(2)
    }
  })

  it('jauh dari jalan = bebas; ruas nonaktif tidak pernah jadi tujuan tempel', () => {
    const far = midOf('E05', 200)
    expect(snapEndpoint(g, far).kind).toBe('free')
    const gi = new RoadGraph(
      edges.map((e) => (e.id === 'E05' ? { ...e, active: false } : e)),
      nodes,
    )
    const s = snapEndpoint(gi, midOf('E05', 10))
    expect(s.kind === 'segment' && s.edgeId === 'E05').toBe(false)
  })
})

describe('splitLineAt', () => {
  it('potongan nyambung dan total panjang sama', () => {
    const line: [number, number][] = [
      [116.85, -0.62],
      [116.851, -0.62],
      [116.851, -0.621],
    ]
    const len = (c: [number, number][]) => {
      let m = 0
      for (let i = 1; i < c.length; i++) {
        const p = c[i - 1] as [number, number]
        const q = c[i] as [number, number]
        m += dist(proj.toXY(p[0], p[1]), proj.toXY(q[0], q[1]))
      }
      return m
    }
    const total = len(line)
    const [a, b] = splitLineAt(line, total / 2)
    expect(a[a.length - 1]).toEqual(b[0])
    expect(Math.abs(len(a) + len(b) - total)).toBeLessThan(0.1)
  })
})

describe('splitEdgeRefs', () => {
  it('maju: lama lalu baru; mundur: baru lalu lama', () => {
    const f = (edge: string): EdgeRef => ({ edge, dir: 'forward' })
    expect(splitEdgeRefs([f('E04'), f('E05'), f('E06')], 'E05', 'E-001')).toEqual([
      f('E04'),
      f('E05'),
      f('E-001'),
      f('E06'),
    ])
    expect(splitEdgeRefs([{ edge: 'E05', dir: 'reverse' }], 'E05', 'E-001')).toEqual([
      { edge: 'E-001', dir: 'reverse' },
      { edge: 'E05', dir: 'reverse' },
    ])
  })
})

describe('repairEdgeRefs', () => {
  const f = (edge: string): EdgeRef => ({ edge, dir: 'forward' })
  const r = (edge: string): EdgeRef => ({ edge, dir: 'reverse' })

  it('menyisipkan potongan baru di rute lama', () => {
    const gs = splitGraph()
    expect(repairEdgeRefs(gs, [f('E04'), f('E05'), f('E06')], 'J2', 'PU_WEST')).toEqual([
      f('E04'),
      f('E05'),
      f('E-001'),
      f('E06'),
    ])
    expect(repairEdgeRefs(gs, [r('E06'), r('E05'), r('E04')], 'PU_WEST', 'J2')).toEqual([
      r('E06'),
      r('E-001'),
      r('E05'),
      r('E04'),
    ])
  })

  it('graf tanpa pecah: input tidak berubah', () => {
    const refs = [f('E04'), f('E05'), f('E06')]
    expect(repairEdgeRefs(g, refs, 'J2', 'PU_WEST')).toEqual(refs)
  })
})

describe('cutOffBy', () => {
  it('ruas buntu satu-satunya ke FS: FS terputus kalau dinonaktifkan atau dijadikan satu arah', () => {
    const ids = nodes.map((n) => n.id)
    expect(cutOffBy(g, 'E21', { active: false }, ids)).toEqual(['FS'])
    expect(cutOffBy(g, 'E21', { two_way: false }, ids)).toContain('FS')
  })

  it('ruas yang punya jalan pengganti tidak memutus apa pun', () => {
    // jalan uji WS ke FS: E21 punya pengganti
    const ws = nodes.find((n) => n.id === 'WS')?.coordinates as [number, number]
    const fs = nodes.find((n) => n.id === 'FS')?.coordinates as [number, number]
    const loop = new RoadGraph(
      [
        ...edges,
        {
          ...(edges.find((e) => e.id === 'E21') as EdgeInput),
          id: 'E-001',
          from_node: 'WS',
          to_node: 'FS',
          coordinates: [ws, fs],
        },
      ],
      nodes,
    )
    expect(
      cutOffBy(
        loop,
        'E21',
        { active: false },
        nodes.map((n) => n.id),
      ),
    ).toEqual([])
  })
})

describe('warpLineEnd', () => {
  const proj = new LocalProjection(SITE_ORIGIN)
  // garis lurus 200 m ke timur, titik tiap 20 m
  const line: [number, number][] = Array.from({ length: 11 }, (_, i) => proj.toLonLat(i * 20, 0))
  const xy = (p: [number, number] | undefined) => proj.toXY(p?.[0] ?? 0, p?.[1] ?? 0)

  it('ujung awal ditarik 30 m ke utara: ujung tepat di tujuan, memudar halus, ujung seberang diam', () => {
    const to = proj.toLonLat(0, 30)
    const w = warpLineEnd(line, to, 'start', proj)
    expect(w[0]).toEqual(to)
    // jangkauan 3 x 30 = 90 m: titik 20 m bergeser hampir penuh, 100 m ke atas tidak
    expect(xy(w[1]).y).toBeGreaterThan(20)
    expect(xy(w[1]).y).toBeLessThan(30)
    expect(xy(w[3]).y).toBeGreaterThan(0)
    expect(xy(w[3]).y).toBeLessThan(xy(w[1]).y)
    for (const i of [5, 6, 10]) expect(w[i]).toEqual(line[i])
  })

  it('ujung akhir: yang bergeser dari belakang; tidak ada titik baru', () => {
    const to = proj.toLonLat(200, -20)
    const w = warpLineEnd(line, to, 'end', proj)
    expect(w).toHaveLength(line.length)
    expect(w[10]).toEqual(to)
    expect(xy(w[9]).y).toBeLessThan(0)
    expect(w[0]).toEqual(line[0])
  })

  it('ruas melingkar: seluruhnya bergeser sejauh simpul', () => {
    const to = proj.toLonLat(10, 10)
    const w = warpLineEnd(line, to, 'both', proj)
    expect(xy(w[5]).x).toBeCloseTo(110, 3)
    expect(xy(w[5]).y).toBeCloseTo(10, 3)
  })
})

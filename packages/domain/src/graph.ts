/**
 * Graf jaringan jalan + Dijkstra + "path" (polyline berukuran meter) untuk simulator dan worker.
 * Lihat docs/07-simulator.md bagian 3.
 */
import { dist, headingDeg, LocalProjection, type LonLat, SITE_ORIGIN, type XY } from './geo'

export type EdgeInput = {
  id: string
  road: string
  road_name: string
  from_node: string
  to_node: string
  kind: string
  length_m: number
  speed_limit_kmh: number
  grade_pct: number | null
  two_way?: boolean
  /** false = tetap di `edges` (rute lama masih bisa dibangun) tapi tidak dipakai Dijkstra */
  active?: boolean
  coordinates: LonLat[]
}

export type NodeInput = { id: string; kind: string; name: string; coordinates: LonLat }

export type EdgeRef = { edge: string; dir: 'forward' | 'reverse' }

type Edge = EdgeInput & { pts: XY[]; lengthM: number }

/** Info per segmen polyline di path. */
export type PathSeg = {
  edgeId: string
  road: string
  kind: string
  speedLimitKmh: number
  /** grade searah perjalanan (%), positif = nanjak */
  gradePct: number
}

export type Path = {
  id: string
  pts: XY[]
  /** jarak kumulatif tiap titik (m) */
  cum: number[]
  /** info segmen ke-i (antara pts[i] dan pts[i+1]) */
  segs: PathSeg[]
  lengthM: number
  /** batas speed tikungan di tiap vertex (km/jam), Infinity kalau lurus */
  cornerKmh: number[]
  fromNode: string
  toNode: string
  edges: EdgeRef[]
}

export type PathPoint = {
  x: number
  y: number
  headingDeg: number
  seg: PathSeg
  segIndex: number
}

export class RoadGraph {
  readonly proj: LocalProjection
  readonly edges = new Map<string, Edge>()
  readonly nodes = new Map<string, NodeInput & { pt: XY }>()
  private readonly adj = new Map<string, { to: string; ref: EdgeRef; cost: number }[]>()

  constructor(edges: EdgeInput[], nodes: NodeInput[], proj = new LocalProjection(SITE_ORIGIN)) {
    this.proj = proj
    for (const n of nodes) this.nodes.set(n.id, { ...n, pt: proj.toXY(n.coordinates[0], n.coordinates[1]) })
    for (const e of edges) {
      const pts = e.coordinates.map(([lon, lat]) => proj.toXY(lon, lat))
      let lengthM = 0
      for (let i = 1; i < pts.length; i++) lengthM += dist(pts[i - 1] as XY, pts[i] as XY)
      this.edges.set(e.id, { ...e, pts, lengthM })
      if (e.active === false) continue
      const cost = lengthM / Math.max(5, e.speed_limit_kmh)
      this.link(e.from_node, e.to_node, { edge: e.id, dir: 'forward' }, cost)
      if (e.two_way !== false) this.link(e.to_node, e.from_node, { edge: e.id, dir: 'reverse' }, cost)
    }
  }

  private link(from: string, to: string, ref: EdgeRef, cost: number) {
    const list = this.adj.get(from) ?? []
    list.push({ to, ref, cost })
    this.adj.set(from, list)
  }

  /** Dijkstra (bobot = waktu tempuh kira-kira). null kalau tidak terhubung. */
  shortestEdges(from: string, to: string): EdgeRef[] | null {
    if (from === to) return []
    const best = new Map<string, number>([[from, 0]])
    const prev = new Map<string, { node: string; ref: EdgeRef }>()
    const open = new Set([from])
    while (open.size > 0) {
      let cur: string | null = null
      let curCost = Number.POSITIVE_INFINITY
      for (const n of open) {
        const c = best.get(n) ?? Number.POSITIVE_INFINITY
        if (c < curCost) {
          cur = n
          curCost = c
        }
      }
      if (cur === null) break
      open.delete(cur)
      if (cur === to) break
      for (const nb of this.adj.get(cur) ?? []) {
        const c = curCost + nb.cost
        if (c < (best.get(nb.to) ?? Number.POSITIVE_INFINITY)) {
          best.set(nb.to, c)
          prev.set(nb.to, { node: cur, ref: nb.ref })
          open.add(nb.to)
        }
      }
    }
    if (!prev.has(to)) return null
    const out: EdgeRef[] = []
    let n = to
    while (n !== from) {
      const p = prev.get(n)
      if (!p) return null
      out.unshift(p.ref)
      n = p.node
    }
    return out
  }

  /** Bangun path dari daftar edge berarah. */
  buildPath(id: string, refs: EdgeRef[], fromNode: string, toNode: string): Path {
    const pts: XY[] = []
    const segs: PathSeg[] = []
    for (const ref of refs) {
      const e = this.edges.get(ref.edge)
      if (!e) throw new Error(`Edge ${ref.edge} tidak ada di graf`)
      const ePts = ref.dir === 'forward' ? e.pts : [...e.pts].reverse()
      const grade = (e.grade_pct ?? 0) * (ref.dir === 'forward' ? 1 : -1)
      const seg: PathSeg = {
        edgeId: e.id,
        road: e.road,
        kind: e.kind,
        speedLimitKmh: e.speed_limit_kmh,
        gradePct: grade,
      }
      const start = pts.length === 0 ? 0 : 1
      for (let i = start; i < ePts.length; i++) {
        pts.push(ePts[i] as XY)
        if (pts.length > 1) segs.push(seg)
      }
    }
    if (pts.length === 0) {
      const n = this.nodes.get(fromNode)
      if (n) pts.push(n.pt)
    }
    const cum = [0]
    for (let i = 1; i < pts.length; i++)
      cum.push((cum[i - 1] as number) + dist(pts[i - 1] as XY, pts[i] as XY))
    const cornerKmh = pts.map((_, i) => cornerLimit(pts, i))
    return { id, pts, cum, segs, lengthM: cum[cum.length - 1] ?? 0, cornerKmh, fromNode, toNode, edges: refs }
  }

  /** Path terpendek antar node. */
  route(from: string, to: string, id = `${from}>${to}`): Path | null {
    const refs = this.shortestEdges(from, to)
    return refs ? this.buildPath(id, refs, from, to) : null
  }

  /** Rute lewat node berurutan (asal, waypoint, ..., tujuan). null kalau ada kaki yang tidak terhubung. */
  routeVia(stops: string[], id = stops.join('>')): Path | null {
    const from = stops[0]
    const to = stops[stops.length - 1]
    if (!from || !to || stops.length < 2) return null
    const refs: EdgeRef[] = []
    for (let i = 1; i < stops.length; i++) {
      const leg = this.shortestEdges(stops[i - 1] as string, stops[i] as string)
      if (!leg) return null
      refs.push(...leg)
    }
    return this.buildPath(id, refs, from, to)
  }

  /** Urutan node yang dilewati daftar edge berarah, mulai dari `from`. */
  nodeSequence(refs: EdgeRef[], from: string): string[] {
    const out = [from]
    for (const r of refs) {
      const e = this.edges.get(r.edge)
      if (e) out.push(r.dir === 'forward' ? e.to_node : e.from_node)
    }
    return out
  }

  /** Node terdekat ke titik XY. */
  nearestNode(p: XY, filter?: (n: NodeInput) => boolean): { id: string; distanceM: number } | null {
    let best: { id: string; distanceM: number } | null = null
    for (const n of this.nodes.values()) {
      if (filter && !filter(n)) continue
      const d = dist(p, n.pt)
      if (!best || d < best.distanceM) best = { id: n.id, distanceM: d }
    }
    return best
  }
}

/** Batas speed tikungan di vertex i: v = sqrt(a_lat x R), a_lat 1,6 m/s2. */
function cornerLimit(pts: XY[], i: number): number {
  if (i === 0 || i >= pts.length - 1) return Number.POSITIVE_INFINITY
  const a = pts[i - 1] as XY
  const b = pts[i] as XY
  const c = pts[i + 1] as XY
  const h1 = Math.atan2(b.y - a.y, b.x - a.x)
  const h2 = Math.atan2(c.y - b.y, c.x - b.x)
  let turn = Math.abs(h2 - h1)
  if (turn > Math.PI) turn = 2 * Math.PI - turn
  if (turn < 0.12) return Number.POSITIVE_INFINITY
  const l = Math.min(dist(a, b), dist(b, c)) / 2
  const r = l / Math.tan(turn / 2)
  return Math.sqrt(1.6 * Math.max(r, 4)) * 3.6
}

/** Titik di path pada jarak d (dibatasi 0..panjang), dengan heading & info segmen. */
export function pointAt(path: Path, d: number, laneOffsetM = 0): PathPoint {
  const { pts, cum, segs } = path
  if (pts.length === 1 || segs.length === 0) {
    const p = pts[0] as XY
    const seg: PathSeg = { edgeId: '', road: '', kind: 'access', speedLimitKmh: 20, gradePct: 0 }
    return { x: p.x, y: p.y, headingDeg: 0, seg, segIndex: 0 }
  }
  const dd = Math.max(0, Math.min(path.lengthM, d))
  // cari segmen (binary search)
  let lo = 0
  let hi = segs.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((cum[mid] as number) <= dd) lo = mid
    else hi = mid - 1
  }
  const a = pts[lo] as XY
  const b = pts[lo + 1] as XY
  const segLen = (cum[lo + 1] as number) - (cum[lo] as number)
  const t = segLen > 0 ? (dd - (cum[lo] as number)) / segLen : 0
  let x = a.x + (b.x - a.x) * t
  let y = a.y + (b.y - a.y) * t
  if (laneOffsetM !== 0 && segLen > 0) {
    // kiri dari arah jalan: vektor (-dy, dx)
    const nx = -(b.y - a.y) / segLen
    const ny = (b.x - a.x) / segLen
    x += nx * laneOffsetM
    y += ny * laneOffsetM
  }
  return { x, y, headingDeg: headingDeg(a, b), seg: segs[lo] as PathSeg, segIndex: lo }
}

/** Edge di jarak d sepanjang path, arahnya, dan offset dari from_node edge itu. null kalau path tanpa edge. */
export function edgeAt(
  g: RoadGraph,
  path: Path,
  d: number,
): { edgeId: string; dir: 'forward' | 'reverse'; offsetM: number } | null {
  let start = 0
  for (let i = 0; i < path.edges.length; i++) {
    const ref = path.edges[i] as EdgeRef
    const e = g.edges.get(ref.edge)
    if (!e) return null
    if (d <= start + e.lengthM || i === path.edges.length - 1) {
      const along = Math.max(0, Math.min(e.lengthM, d - start))
      return { edgeId: e.id, dir: ref.dir, offsetM: ref.dir === 'forward' ? along : e.lengthM - along }
    }
    start += e.lengthM
  }
  return null
}

/** `keep_left`/`keep_right` = ambil cabang paling kiri/kanan di pertigaan Y (cabang). */
export type ManeuverKind = 'left' | 'right' | 'straight' | 'keep_left' | 'keep_right' | 'uturn' | 'arrive'

/**
 * Langkah pemandu arah tablet: `atM` = jarak dari awal rute, `road` = kode jalan sesudah simpang, `from` = kode jalan
 * sebelum simpang (jalan yang dilalui unit menuju langkah ini).
 */
export type RouteStep = {
  atM: number
  kind: ManeuverKind
  road: string
  from: string
  lon: number
  lat: number
}

/** Arah dibaca dari titik 25 m sebelum dan sesudah simpang (spec Site Editor bagian 9). */
const PROBE_M = 25
const STRAIGHT_DEG = 25
const UTURN_DEG = 150
/** Cabang "ke depan" di simpang: belok paling banyak segini dari arah datang. */
const FORK_DEG = 60

/** Titik `m` meter sepanjang polyline (ujung polyline kalau lebih pendek). */
function probeAlong(pts: readonly XY[], m: number): XY {
  let left = m
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as XY
    const b = pts[i] as XY
    const d = dist(a, b)
    if (d >= left && d > 0) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d }
    left -= d
  }
  return pts[pts.length - 1] as XY
}

/**
 * Cabang: di simpul ada >= 2 ruas keluar yang mengarah ke depan (<= FORK_DEG dari arah datang) dan ruas pilihan
 * paling kiri atau paling kanan di antaranya. null kalau bukan cabang atau pilihan di tengah.
 */
function forkSide(
  g: RoadGraph,
  node: string,
  at: XY,
  inHeading: number,
  inEdge: string,
  outEdge: string,
): 'keep_left' | 'keep_right' | null {
  const exits: { id: string; turn: number }[] = []
  for (const e of g.edges.values()) {
    if (e.active === false || e.id === inEdge) continue
    const pts =
      e.from_node === node ? e.pts : e.to_node === node && e.two_way !== false ? [...e.pts].reverse() : null
    if (!pts) continue
    const turn = ((headingDeg(at, probeAlong(pts, PROBE_M)) - inHeading + 540) % 360) - 180
    if (Math.abs(turn) <= FORK_DEG) exits.push({ id: e.id, turn })
  }
  if (exits.length < 2 || !exits.some((x) => x.id === outEdge)) return null
  exits.sort((a, b) => a.turn - b.turn)
  if (exits[0]?.id === outEdge) return 'keep_left'
  if (exits[exits.length - 1]?.id === outEdge) return 'keep_right'
  return null
}

/**
 * Belokan sepanjang rute untuk pemandu arah tablet. Simpang = simpul dengan >= 3 ruas aktif; lurus di jalan yang
 * sama tidak jadi langkah, kecuali di cabang (ambil kiri/kanan). Selalu diakhiri `arrive`. Ruas tidak dikenal atau
 * rute kosong: `[]`.
 */
export function routeManeuvers(g: RoadGraph, edges: EdgeRef[], fromNode: string): RouteStep[] {
  if (edges.length === 0 || edges.some((r) => !g.edges.has(r.edge))) return []
  const path = g.buildPath('steps', edges, fromNode, fromNode)
  const degree = new Map<string, number>()
  for (const e of g.edges.values()) {
    if (e.active === false) continue
    degree.set(e.from_node, (degree.get(e.from_node) ?? 0) + 1)
    degree.set(e.to_node, (degree.get(e.to_node) ?? 0) + 1)
  }
  const out: RouteStep[] = []
  const push = (atM: number, kind: ManeuverKind, road: string, from: string) => {
    const p = pointAt(path, atM)
    const [lon, lat] = g.proj.toLonLat(p.x, p.y)
    out.push({
      atM: Math.round(atM * 10) / 10,
      kind,
      road,
      from,
      lon: Math.round(lon * 1e7) / 1e7,
      lat: Math.round(lat * 1e7) / 1e7,
    })
  }
  let at = 0
  for (let i = 0; i < edges.length - 1; i++) {
    const ref = edges[i] as EdgeRef
    const e = g.edges.get(ref.edge) as Edge
    const next = g.edges.get((edges[i + 1] as EdgeRef).edge) as Edge
    at += e.lengthM
    const node = ref.dir === 'forward' ? e.to_node : e.from_node
    if ((degree.get(node) ?? 0) < 3) continue
    const here = pointAt(path, at)
    const before = pointAt(path, at - PROBE_M)
    const after = pointAt(path, at + PROBE_M)
    const inHeading = headingDeg(before, here)
    const turn = ((headingDeg(here, after) - inHeading + 540) % 360) - 180
    const abs = Math.abs(turn)
    const fork = forkSide(g, node, here, inHeading, e.id, next.id)
    if (fork) push(at, fork, next.road, e.road)
    else if (abs < STRAIGHT_DEG) {
      if (next.road !== e.road) push(at, 'straight', next.road, e.road)
    } else push(at, abs > UTURN_DEG ? 'uturn' : turn > 0 ? 'right' : 'left', next.road, e.road)
  }
  const last = (g.edges.get((edges[edges.length - 1] as EdgeRef).edge) as Edge).road
  push(path.lengthM, 'arrive', last, last)
  return out
}

/** Batas speed tikungan terdekat dalam `lookaheadM` di depan posisi d (km/jam) + jaraknya. */
export function nextCorner(
  path: Path,
  d: number,
  lookaheadM: number,
): { kmh: number; distanceM: number } | null {
  let best: { kmh: number; distanceM: number } | null = null
  for (let i = 1; i < path.pts.length - 1; i++) {
    const at = path.cum[i] as number
    if (at < d) continue
    if (at - d > lookaheadM) break
    const kmh = path.cornerKmh[i] as number
    if (Number.isFinite(kmh) && (!best || kmh < best.kmh)) best = { kmh, distanceM: at - d }
  }
  return best
}

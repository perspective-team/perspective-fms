/**
 * Helper menggambar jalan di Site Editor: tempel ujung, potong garis, tulis ulang daftar edge rute.
 * Lihat docs/superpowers/specs/2026-11-12-site-editor-design.md bagian 7.2.
 */
import { dist, LocalProjection, type LonLat, SITE_ORIGIN, type XY } from './geo'
import { type EdgeRef, RoadGraph } from './graph'

export type Snap =
  | { kind: 'node'; nodeId: string; lonlat: [number, number] }
  | { kind: 'segment'; edgeId: string; atM: number; lonlat: [number, number] }
  | { kind: 'free'; lonlat: [number, number] }

/** Proyeksi titik ke polyline: jarak tegak lurus, jarak sepanjang garis, dan titiknya. */
function project(pts: XY[], p: XY): { d: number; atM: number; at: XY } {
  let best = { d: Number.POSITIVE_INFINITY, atM: 0, at: pts[0] as XY }
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as XY
    const b = pts[i] as XY
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
    const at = { x: a.x + t * dx, y: a.y + t * dy }
    const d = dist(p, at)
    if (d < best.d) best = { d, atM: acc + t * Math.sqrt(len2), at }
    acc += Math.sqrt(len2)
  }
  return best
}

/** Tempel ujung jalan: simpul dalam `maxM` menang, lalu ruas aktif terdekat, kalau tidak titik bebas. */
export function snapEndpoint(g: RoadGraph, lonlat: [number, number], maxM = 25): Snap {
  const p = g.proj.toXY(lonlat[0], lonlat[1])
  const n = g.nearestNode(p)
  if (n && n.distanceM <= maxM) {
    const node = g.nodes.get(n.id)
    return { kind: 'node', nodeId: n.id, lonlat: [...(node?.coordinates ?? lonlat)] as [number, number] }
  }
  let best: { edgeId: string; d: number; atM: number; at: XY } | null = null
  for (const e of g.edges.values()) {
    if (e.active === false) continue
    const r = project(e.pts, p)
    if (r.d <= maxM && (!best || r.d < best.d)) best = { edgeId: e.id, ...r }
  }
  if (best)
    return {
      kind: 'segment',
      edgeId: best.edgeId,
      atM: best.atM,
      lonlat: g.proj.toLonLat(best.at.x, best.at.y),
    }
  return { kind: 'free', lonlat }
}

/** Potong garis pada jarak `atM` dari awal. Titik potong = titik akhir A = titik awal B. */
export function splitLineAt(
  coords: LonLat[],
  atM: number,
  proj = new LocalProjection(SITE_ORIGIN),
): [[number, number][], [number, number][]] {
  const pts = coords.map(([lon, lat]) => proj.toXY(lon, lat))
  const a: [number, number][] = [[coords[0]?.[0] ?? 0, coords[0]?.[1] ?? 0]]
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] as XY
    const q = pts[i] as XY
    const l = dist(p, q)
    if (acc + l >= atM && l > 0) {
      const t = Math.max(0, Math.min(1, (atM - acc) / l))
      const cut = proj.toLonLat(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t)
      a.push(cut)
      const b: [number, number][] = [
        cut,
        ...coords.slice(i).map(([lon, lat]) => [lon, lat] as [number, number]),
      ]
      return [a, b]
    }
    acc += l
    a.push([coords[i]?.[0] ?? 0, coords[i]?.[1] ?? 0])
  }
  const last = a[a.length - 1] as [number, number]
  return [a, [last, last]]
}

/** Ruas `oldId` dipecah jadi `oldId` (awal) + `newId` (akhir): sisipkan di daftar edge berarah. */
export function splitEdgeRefs(refs: EdgeRef[], oldId: string, newId: string): EdgeRef[] {
  return refs.flatMap((r) =>
    r.edge !== oldId
      ? [r]
      : r.dir === 'forward'
        ? [r, { edge: newId, dir: 'forward' as const }]
        : [{ edge: newId, dir: 'reverse' as const }, r],
  )
}

/** Sambung ulang daftar edge yang putus (mis. rute file setelah ruas dipecah). null kalau tidak bisa. */
export function repairEdgeRefs(
  g: RoadGraph,
  refs: EdgeRef[],
  fromNode: string,
  toNode: string,
): EdgeRef[] | null {
  const out: EdgeRef[] = []
  let cur = fromNode
  for (const r of refs) {
    const e = g.edges.get(r.edge)
    if (!e) return null
    const start = r.dir === 'forward' ? e.from_node : e.to_node
    if (start !== cur) {
      const bridge = g.shortestEdges(cur, start)
      if (!bridge) return null
      out.push(...bridge)
    }
    out.push(r)
    cur = r.dir === 'forward' ? e.to_node : e.from_node
  }
  if (cur !== toNode) {
    const bridge = g.shortestEdges(cur, toNode)
    if (!bridge) return null
    out.push(...bridge)
  }
  return out
}

/**
 * Simpul (dari `nodeIds`) yang sekarang tersambung dua arah ke `hub` tapi putus kalau ruas `edgeId` diubah
 * (`active: false` atau `two_way: false`). Jaringan jalan site berbentuk pohon, jadi banyak ruas satu-satunya jalan.
 */
export function cutOffBy(
  g: RoadGraph,
  edgeId: string,
  patch: { active?: boolean; two_way?: boolean },
  nodeIds: string[],
  hub = nodeIds.includes('ROM') ? 'ROM' : (nodeIds[0] ?? ''),
): string[] {
  const inputs = [...g.edges.values()].map(({ pts: _p, lengthM: _l, ...e }) =>
    e.id === edgeId ? { ...e, ...patch } : e,
  )
  const g2 = new RoadGraph(inputs, [...g.nodes.values()], g.proj)
  const linked = (gr: RoadGraph, n: string) =>
    n === hub || (gr.shortestEdges(hub, n) !== null && gr.shortestEdges(n, hub) !== null)
  return nodeIds.filter((n) => g.nodes.has(n) && linked(g, n) && !linked(g2, n))
}

/**
 * Jangkauan tekukan ruas saat simpulnya digeser (m sepanjang garis, server dan pratinjau editor). Pendek:
 * cuma bagian dekat simpul yang ikut, bentuk jalan selebihnya tetap; engsel dirapikan sendiri di tab Road.
 */
export const NODE_WARP_M = 30

/**
 * Ujung ruas ditarik ke `to` (simpul di ujung itu digeser) tanpa membuat potongan lurus baru: tiap titik garis
 * ikut bergeser searah, penuh di ujung yang digeser lalu memudar halus (kosinus) sampai nol sejauh `falloff`
 * meter sepanjang garis. Titik sesudah itu, termasuk ujung seberang, tidak berubah. `falloff` bawaan 3x jarak
 * geser, minimal 50 m, maksimal panjang ruas. Ruas melingkar (dua ujung simpul yang sama): seluruhnya bergeser.
 */
export function warpLineEnd(
  coords: LonLat[],
  to: LonLat,
  end: 'start' | 'end' | 'both',
  proj = new LocalProjection(SITE_ORIGIN),
  falloff?: number,
): [number, number][] {
  const out = coords.map(([lon, lat]) => [lon, lat] as [number, number])
  if (out.length === 0) return out
  const pts = coords.map(([lon, lat]) => proj.toXY(lon, lat))
  const anchor = end === 'end' ? (pts[pts.length - 1] as XY) : (pts[0] as XY)
  const target = proj.toXY(to[0], to[1])
  const dx = target.x - anchor.x
  const dy = target.y - anchor.y
  const shift = (p: XY, w: number) => proj.toLonLat(p.x + dx * w, p.y + dy * w)
  if (end === 'both') return pts.map((p) => shift(p, 1))
  // jarak sepanjang garis dari ujung yang digeser
  const order = end === 'start' ? pts.map((_, i) => i) : pts.map((_, i) => pts.length - 1 - i)
  const total = pts.reduce((s, p, i) => (i === 0 ? 0 : s + dist(pts[i - 1] as XY, p)), 0)
  const reach = Math.min(total, falloff ?? Math.max(50, 3 * Math.hypot(dx, dy)))
  let acc = 0
  for (let k = 0; k < order.length; k++) {
    const i = order[k] as number
    if (k > 0) acc += dist(pts[order[k - 1] as number] as XY, pts[i] as XY)
    if (acc >= reach) break
    const w = reach === 0 ? 1 : 0.5 * (1 + Math.cos((Math.PI * acc) / reach))
    out[i] = shift(pts[i] as XY, w)
  }
  // ujung yang digeser tepat di simpulnya
  out[end === 'start' ? 0 : out.length - 1] = [to[0], to[1]]
  return out
}

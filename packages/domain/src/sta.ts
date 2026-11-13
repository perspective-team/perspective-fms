/**
 * STA (chainage) per kode jalan utuh: dihitung dari geometri, tidak disimpan.
 * Titik nol = ujung rantai yang cuma jadi from_node (HR-01: ROM, sama dengan patok KM).
 * Lihat docs/superpowers/specs/2026-11-12-site-editor-design.md bagian 7.4.
 */
import { formatSta } from './format'
import { dist, LocalProjection, type LonLat, SITE_ORIGIN, type XY } from './geo'

export type StaSegment = {
  id: string
  road: string
  from_node: string
  to_node: string
  coordinates: LonLat[]
  active?: boolean
}

export type RoadChain = {
  road: string
  startNode: string
  items: { id: string; reversed: boolean; startM: number; lengthM: number }[]
}

export type StaPoint = {
  road: string
  m: number
  label: string
  m100: boolean
  segmentId: string
  lon: number
  lat: number
  /** sudut label searah jalan (derajat searah jarum jam dari timur), dijaga -90 sampai < 90 supaya tegak */
  rot: number
}

const DEFAULT_PROJ = new LocalProjection(SITE_ORIGIN)

function lineLength(coords: LonLat[], proj: LocalProjection): number {
  let m = 0
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1] as LonLat
    const b = coords[i] as LonLat
    m += dist(proj.toXY(a[0], a[1]), proj.toXY(b[0], b[1]))
  }
  return m
}

const byId = (a: StaSegment, b: StaSegment) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Rantai ruas satu kode jalan (segs boleh campur kode: dikelompokkan per `road`). */
export function chainRoad(segs: StaSegment[], proj: LocalProjection = DEFAULT_PROJ): RoadChain[] {
  const groups = new Map<string, StaSegment[]>()
  for (const s of segs) groups.set(s.road, [...(groups.get(s.road) ?? []), s])
  const out: RoadChain[] = []
  for (const [road, list] of groups) {
    const sorted = [...list].sort(byId)
    const adj = new Map<string, StaSegment[]>()
    for (const s of sorted) {
      adj.set(s.from_node, [...(adj.get(s.from_node) ?? []), s])
      adj.set(s.to_node, [...(adj.get(s.to_node) ?? []), s])
    }
    const visited = new Set<string>()
    // shortcut: cabang/celah dalam satu kode mulai lagi dari 0, upgrade kalau ada kode jalan yang benar-benar bercabang
    while (visited.size < sorted.length) {
      const left = sorted.filter((s) => !visited.has(s.id))
      const toNodes = new Set(left.map((s) => s.to_node))
      const start =
        left.find((s) => !toNodes.has(s.from_node))?.from_node ?? (left[0] as StaSegment).from_node
      const chain: RoadChain = { road, startNode: start, items: [] }
      let cur = start
      let m = 0
      for (;;) {
        const next = (adj.get(cur) ?? []).find((s) => !visited.has(s.id))
        if (!next) break
        visited.add(next.id)
        const reversed = next.from_node !== cur
        const lengthM = lineLength(next.coordinates, proj)
        chain.items.push({ id: next.id, reversed, startM: m, lengthM })
        m += lengthM
        cur = reversed ? next.from_node : next.to_node
      }
      out.push(chain)
    }
  }
  return out
}

/** Sudut garis a ke b untuk `text-rotate` MapLibre (searah jarum jam dari timur), dibalik supaya teks tidak terbalik. */
function uprightRot(a: XY, b: XY): number {
  let r = (-Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  if (r >= 90) r -= 180
  if (r < -90) r += 180
  return r
}

/** Titik di garis XY pada jarak d dari awal, plus sudut label di situ. */
function along(pts: XY[], d: number): XY & { rot: number } {
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as XY
    const b = pts[i] as XY
    const l = dist(a, b)
    if (acc + l >= d) {
      const t = l > 0 ? (d - acc) / l : 0
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, rot: uprightRot(a, b) }
    }
    acc += l
  }
  const n = pts.length
  return { ...(pts[n - 1] as XY), rot: n > 1 ? uprightRot(pts[n - 2] as XY, pts[n - 1] as XY) : 0 }
}

/** Titik STA otomatis tiap `step` m per kode jalan; hanya di ruas aktif, rantai tetap lewat ruas nonaktif. */
export function staPoints(segs: StaSegment[], step = 50, proj: LocalProjection = DEFAULT_PROJ): StaPoint[] {
  const seg = new Map(segs.map((s) => [s.id, s]))
  const out: StaPoint[] = []
  for (const chain of chainRoad(segs, proj)) {
    chain.items.forEach((it, idx) => {
      const s = seg.get(it.id) as StaSegment
      if (s.active === false) return
      const coords = it.reversed ? [...s.coordinates].reverse() : s.coordinates
      const pts = coords.map(([lon, lat]) => proj.toXY(lon, lat))
      const end = it.startM + it.lengthM
      for (let k = Math.ceil(it.startM / step - 1e-9); k * step <= end + 1e-6; k++) {
        const m = k * step
        // titik di simpul bersama cuma milik ruas pertama
        if (idx > 0 && Math.abs(m - it.startM) < 1e-6) continue
        const p = along(pts, m - it.startM)
        const [lon, lat] = proj.toLonLat(p.x, p.y)
        const rot = Math.round(p.rot) === 90 ? -90 : Math.round(p.rot)
        out.push({
          road: chain.road,
          m,
          label: formatSta(m),
          m100: m % 100 === 0,
          segmentId: s.id,
          lon,
          lat,
          rot,
        })
      }
    })
  }
  return out
}

/** Chainage jalan di titik `offsetM` dari from_node ruas `segmentId`. null kalau ruas tidak ada. */
export function chainOffsetAt(
  segs: StaSegment[],
  segmentId: string,
  offsetM: number,
  proj: LocalProjection = DEFAULT_PROJ,
): number | null {
  const s = segs.find((x) => x.id === segmentId)
  if (!s) return null
  for (const chain of chainRoad(
    segs.filter((x) => x.road === s.road),
    proj,
  )) {
    const it = chain.items.find((i) => i.id === segmentId)
    if (it) return it.reversed ? it.startM + it.lengthM - offsetM : it.startM + offsetM
  }
  return null
}

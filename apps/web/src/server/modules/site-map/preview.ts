import type { SitePreview } from '@fms/shared'

type Bounds = [west: number, south: number, east: number, north: number]
type Input = {
  image: Bounds | null
  roads: { geometry: { coordinates: number[][] } }[]
  areas: { type: string; geometry: { coordinates: number[][][][] } }[]
}

const KINDS = ['loading', 'dumping'] as const
/** Sisi terpanjang isi peta dalam satuan SVG. Titik dibulatkan ke 1 satuan, jadi path-nya kecil. */
const SIZE = 1000
const PAD = 80

/** Jalan dan area kerja jadi path SVG. Proyeksi datar: cukup untuk gambar kecil satu site. */
export function buildPreview({ image, roads, areas }: Input): SitePreview {
  const shown = areas.filter((a) => KINDS.some((k) => k === a.type))
  const all = [
    ...roads.flatMap((r) => r.geometry.coordinates),
    ...shown.flatMap((a) => a.geometry.coordinates.flat(2)),
  ]
  if (all.length === 0) return { viewBox: null, image: null, roads: '', areas: [], project: [0, 0, 0, 0] }

  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [lng = 0, lat = 0] of all) {
    w = Math.min(w, lng)
    e = Math.max(e, lng)
    s = Math.min(s, lat)
    n = Math.max(n, lat)
  }
  const shrink = Math.cos((((s + n) / 2) * Math.PI) / 180)
  const scale = SIZE / (Math.max((e - w) * shrink, n - s) || 1)
  const x = (lng: number) => Math.round((lng - w) * shrink * scale)
  const y = (lat: number) => Math.round((n - lat) * scale)

  const line = (points: number[][]) => {
    const xy = points.map(([lng = 0, lat = 0]) => `${x(lng)} ${y(lat)}`)
    // titik yang jatuh di tempat sama sesudah dibulatkan dibuang
    return `M${xy.filter((p, i) => p !== xy[i - 1]).join('L')}`
  }

  return {
    viewBox: [-PAD, -PAD, x(e) + 2 * PAD, y(s) + 2 * PAD],
    image: image && [x(image[0]), y(image[3]), x(image[2]) - x(image[0]), y(image[1]) - y(image[3])],
    roads: roads.map((r) => line(r.geometry.coordinates)).join(''),
    areas: KINDS.map((kind) => {
      const rings = shown
        .filter((a) => a.type === kind)
        .flatMap((a) => a.geometry.coordinates.map((polygon) => polygon[0] ?? []))
        .filter((ring) => ring.length > 0)
      return {
        kind,
        shape: rings.map((ring) => `${line(ring)}Z`).join(''),
        // area 70 m di site 40 km tidak terlihat: titik di tengahnya digambar dengan ukuran layar tetap
        dots: rings
          .map((ring) => {
            const [xs, ys] = [ring.map((p) => x(p[0] ?? 0)), ring.map((p) => y(p[1] ?? 0))]
            const mid = (v: number[]) => Math.round((Math.min(...v) + Math.max(...v)) / 2)
            return `M${mid(xs)} ${mid(ys)}h0`
          })
          .join(''),
      }
    }).filter((a) => a.shape),
    project: [w, n, shrink * scale, scale],
  }
}

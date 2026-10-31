/**
 * Geometri lokal site: proyeksi equirectangular ke meter di sekitar titik acuan.
 * Error < 0,1% untuk area 6 x 5 km, jauh lebih cepat dari rumus geodesik per tick.
 */
export type LonLat = readonly [number, number]
export type XY = { x: number; y: number }

const M_PER_DEG_LAT = 110_574
const M_PER_DEG_LON_EQ = 111_320

export class LocalProjection {
  readonly lon0: number
  readonly lat0: number
  private readonly kx: number
  private readonly ky = M_PER_DEG_LAT

  constructor(origin: LonLat) {
    this.lon0 = origin[0]
    this.lat0 = origin[1]
    this.kx = M_PER_DEG_LON_EQ * Math.cos((this.lat0 * Math.PI) / 180)
  }

  toXY(lon: number, lat: number): XY {
    return { x: (lon - this.lon0) * this.kx, y: (lat - this.lat0) * this.ky }
  }

  toLonLat(x: number, y: number): [number, number] {
    return [this.lon0 + x / this.kx, this.lat0 + y / this.ky]
  }
}

/** Titik acuan Site Bukit Arang (tengah peta, site-meta.json > center). */
export const SITE_ORIGIN: LonLat = [116.848748, -0.618634]

export function dist(a: XY, b: XY): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Heading kompas (0 = utara, searah jarum jam) dari vektor a ke b. */
export function headingDeg(a: XY, b: XY): number {
  const deg = (Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI
  return (deg + 360) % 360
}

/** Point in polygon (ray casting) untuk ring dalam koordinat XY. */
export function pointInRing(p: XY, ring: readonly XY[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as XY
    const b = ring[j] as XY
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Jarak titik ke segmen garis AB (meter). */
export function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export type BBox = { minX: number; minY: number; maxX: number; maxY: number }

export function bboxOf(points: readonly XY[]): BBox {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

export function inBBox(p: XY, b: BBox, pad = 0): boolean {
  return p.x >= b.minX - pad && p.x <= b.maxX + pad && p.y >= b.minY - pad && p.y <= b.maxY + pad
}

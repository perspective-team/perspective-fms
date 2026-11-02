import type { Feature } from 'geojson'

export type TrackPoint = { t: number; lon: number; lat: number; spd: number; hdg: number | null }

/** Skala speed sekuensial (lambat terang, cepat pekat) dalam bucket supaya terbaca. */
export function speedBucket(spd: number) {
  return spd < 5 ? 0 : spd < 15 ? 1 : spd < 25 ? 2 : spd < 35 ? 3 : 4
}

/** Lompatan posisi (restart simulator / GPS hilang) tidak digambar sebagai garis lurus. */
function isJump(a: { t: number; lon: number; lat: number }, b: { t: number; lon: number; lat: number }) {
  const dx = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  const dy = (b.lat - a.lat) * 110_540
  const sec = Math.max(1, (b.t - a.t) / 1000)
  return Math.hypot(dx, dy) / sec > 33 // > ~120 km/jam
}

/** Jejak jadi garis per bucket speed: segmen berurutan dengan bucket sama digabung (12 jam ~8.600 segmen jadi ratusan garis). */
export function trackLines(pts: TrackPoint[]): Feature[] {
  const out: Feature[] = []
  let line: number[][] | null = null
  let bucket = -1
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    if (!a || !b || b.t - a.t > 60_000 || isJump(a, b)) {
      line = null
      continue
    }
    const bk = speedBucket(b.spd)
    if (line && bk === bucket) line.push([b.lon, b.lat])
    else {
      line = [
        [a.lon, a.lat],
        [b.lon, b.lat],
      ]
      bucket = bk
      out.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: line },
        properties: { b: bk },
      })
    }
  }
  return out
}

/** Titik jejak terdekat ke waktu `t` (jejak urut waktu, cari biner). */
export function nearestPoint(pts: TrackPoint[], t: number): TrackPoint | undefined {
  let lo = 0
  let hi = pts.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((pts[mid]?.t ?? 0) < t) lo = mid + 1
    else hi = mid
  }
  const a = pts[lo - 1]
  const b = pts[lo]
  if (!a) return b
  if (!b) return a
  return t - a.t <= b.t - t ? a : b
}

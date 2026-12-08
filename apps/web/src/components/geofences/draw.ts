/** Helper geometri editor geofence. Ring disimpan terbuka (tanpa titik penutup) selama diedit. */
import { circle, distance, kinks, pointToPolygonDistance, polygon, simplify } from '@turf/turf'
import type { MultiPolygon, Polygon } from 'geojson'

/** Jarak maksimal titik henti dari tepi area (m), sama dengan `NODE_SNAP_MAX_M` server. */
export const STOP_NODE_MAX_M = 20

/**
 * Simpul road calon titik henti truk area muat/buang: di dalam area atau paling jauh 20 m dari tepinya.
 * Urutan: di dalam dulu, lalu terdekat. `distM` 0 = di dalam area. Server tetap memeriksa ulang.
 */
export function stopNodeOptions(
  area: Polygon | MultiPolygon,
  nodes: { id: string; name: string; coordinates: LngLat }[],
): { id: string; name: string; distM: number }[] {
  return nodes
    .map((n) => ({ ...n, d: pointToPolygonDistance(n.coordinates, area, { units: 'meters' }) }))
    .filter((n) => n.d <= STOP_NODE_MAX_M)
    .sort((a, b) => Math.max(0, a.d) - Math.max(0, b.d) || a.id.localeCompare(b.id))
    .map((n) => ({ id: n.id, name: n.name, distM: Math.max(0, Math.round(n.d)) }))
}

export type LngLat = [number, number]

export type Draft =
  /** `others`: polygon lain dari MultiPolygon (mis. kotak destination di tiap jalan masuk), ikut disimpan */
  | { shape: 'polygon'; ring: LngLat[]; closed: boolean; others?: LngLat[][] }
  | { shape: 'circle'; center: LngLat; radiusM: number; closed: boolean }

export const CIRCLE_STEPS = 48

/** Bulatkan ke 7 desimal (~1 cm) supaya payload rapi dan cocok dengan ST_AsGeoJSON(geom, 7). */
const r7 = (n: number) => Math.round(n * 1e7) / 1e7
const round = (p: LngLat): LngLat => [r7(p[0]), r7(p[1])]

export function circleRing(center: LngLat, radiusM: number): LngLat[] {
  const c = circle(center, radiusM / 1000, { steps: CIRCLE_STEPS, units: 'kilometers' })
  const ring = (c.geometry.coordinates[0] ?? []) as LngLat[]
  return ring.slice(0, -1).map(round)
}

export function distanceM(a: LngLat, b: LngLat): number {
  return distance(a, b, { units: 'kilometers' }) * 1000
}

/** Ring terbuka dari draft (lingkaran diubah jadi polygon). */
export function openRing(d: Draft): LngLat[] {
  return d.shape === 'circle' ? circleRing(d.center, d.radiusM) : d.ring
}

/**
 * Buang titik kembar berurutan (sesudah dibulatkan), termasuk titik akhir yang sama dengan titik awal.
 * Potongan PostGIS (kotak destination yang dipotong area kerja) dan putar/geser bisa menghasilkan titik
 * kembar, dan turf `kinks` menganggapnya garis saling silang padahal bentuknya sah.
 */
export function dedupeRing(open: LngLat[]): LngLat[] {
  const out: LngLat[] = []
  for (const p of open.map(round)) {
    const last = out[out.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p)
  }
  while (out.length > 1) {
    const a = out[0] as LngLat
    const z = out[out.length - 1] as LngLat
    if (a[0] !== z[0] || a[1] !== z[1]) break
    out.pop()
  }
  return out
}

const closeRing = (open: LngLat[]): LngLat[] | null => {
  const ring = dedupeRing(open)
  const first = ring[0]
  return ring.length < 3 || !first ? null : [...ring, first]
}

/**
 * Polygon GeoJSON tertutup, siap dikirim ke API. null kalau titik kurang dari 3.
 * Draft dengan `others` jadi MultiPolygon (ring aktif dulu), supaya polygon lain tidak hilang saat disimpan.
 */
export function toPolygon(
  d: Draft,
): { type: 'Polygon'; coordinates: [LngLat[]] } | { type: 'MultiPolygon'; coordinates: LngLat[][][] } | null {
  const ring = closeRing(openRing(d))
  if (!ring) return null
  const others = d.shape === 'polygon' ? (d.others ?? []) : []
  if (!others.length) return { type: 'Polygon', coordinates: [ring] }
  const rest = others.map(closeRing).filter((r): r is LngLat[] => r !== null)
  return { type: 'MultiPolygon', coordinates: [[ring], ...rest.map((r) => [r])] }
}

/** Ring aktif ditukar dengan polygon lain ke-`k` (klik polygon lain di alat ubah bentuk). */
export function swapRing(d: Draft, k: number): Draft {
  const next = d.shape === 'polygon' ? d.others?.[k] : undefined
  if (d.shape !== 'polygon' || !next) return d
  const others = (d.others ?? []).slice()
  others[k] = d.ring
  return { ...d, ring: next, others }
}

/** Garis polygon aktif saling silang? (ditolak server juga, ini supaya peringatan muncul lebih awal) */
export function selfIntersects(d: Draft): boolean {
  const ring = d.shape === 'polygon' ? closeRing(d.ring) : null
  if (!ring) return false
  return kinks(polygon([ring])).features.length > 0
}

/** Titik tengah tiap sisi, untuk menyisipkan titik baru. */
export function midpoints(ring: LngLat[]): { at: number; p: LngLat }[] {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a
    return { at: i + 1, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as LngLat }
  })
}

export function insertAt(ring: LngLat[], at: number, p: LngLat): LngLat[] {
  return [...ring.slice(0, at), p, ...ring.slice(at)]
}

export function removeAt(ring: LngLat[], i: number): LngLat[] {
  return ring.length <= 3 ? ring : ring.filter((_, j) => j !== i)
}

export function translateRing(ring: LngLat[], dx: number, dy: number): LngLat[] {
  return ring.map(([lon, lat]) => round([lon + dx, lat + dy]))
}

/** 4 sudut kotak batas: SW, SE, NE, NW. */
export function bboxCorners(ring: LngLat[]): LngLat[] {
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  const [w, e, s, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
  ]
}

/** Posisi pegangan skala: sudut kotak batas didorong 15% keluar, supaya tidak menimpa titik sudut persegi. */
export function handleCorners(ring: LngLat[]): LngLat[] {
  return scaleRing(bboxCorners(ring), ringCenter(ring), 1.15)
}

/** Tengah kotak batas. */
export function ringCenter(ring: LngLat[]): LngLat {
  const [sw, , ne] = bboxCorners(ring)
  return round([((sw?.[0] ?? 0) + (ne?.[0] ?? 0)) / 2, ((sw?.[1] ?? 0) + (ne?.[1] ?? 0)) / 2])
}

/**
 * Skala seragam dari `center`. Linear di derajat = linear di meter lokal (proyeksi equirectangular),
 * jadi bentuk tidak gepeng. Faktor minimal 0,05 supaya tidak membalik atau jadi titik.
 */
export function scaleRing(ring: LngLat[], center: LngLat, factor: number): LngLat[] {
  const f = Math.max(0.05, factor)
  return ring.map(([lon, lat]) =>
    round([center[0] + (lon - center[0]) * f, center[1] + (lat - center[1]) * f]),
  )
}

/** Faktor skala dari seret pegangan: jarak sekarang / jarak awal ke titik tengah. */
export function scaleFactor(center: LngLat, start: LngLat, now: LngLat): number {
  const d0 = distanceM(center, start)
  return d0 === 0 ? 1 : distanceM(center, now) / d0
}

/** Skala bujur ke meter lokal relatif lintang (equirectangular): putar di bidang ini supaya bentuk tidak gepeng. */
const lonScale = (lat: number) => Math.cos((lat * Math.PI) / 180)

/** Sudut (radian, berlawanan jarum jam dari timur) titik `p` dilihat dari `center`, di bidang meter lokal. */
export function angleOf(center: LngLat, p: LngLat): number {
  return Math.atan2(p[1] - center[1], (p[0] - center[0]) * lonScale(center[1]))
}

/** Putar ring sebesar `rad` (positif = berlawanan jarum jam) di sekitar `center`, tanpa mengubah ukuran. */
export function rotateRing(ring: LngLat[], center: LngLat, rad: number): LngLat[] {
  const k = lonScale(center[1])
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return ring.map(([lon, lat]) => {
    const x = (lon - center[0]) * k
    const y = lat - center[1]
    return round([center[0] + (x * cos - y * sin) / k, center[1] + x * sin + y * cos])
  })
}

/** Sudut putar yang dikunci ke kelipatan `stepDeg` (tahan Shift saat memutar). */
export function snapAngle(rad: number, stepDeg = 15): number {
  const step = (stepDeg * Math.PI) / 180
  return Math.round(rad / step) * step
}

/**
 * Pegangan putar: di atas tengah sisi utara kotak pegangan skala, sejauh 25% tinggi kotak (min 8 m).
 * Hasil: [pangkal di sisi kotak, pegangan].
 */
export function rotateHandle(ring: LngLat[]): [LngLat, LngLat] {
  const box = handleCorners(ring)
  const [sw, , ne] = box
  const w = sw?.[0] ?? 0
  const e = ne?.[0] ?? 0
  const s = sw?.[1] ?? 0
  const n = ne?.[1] ?? 0
  const lift = Math.max((n - s) * 0.25, 8 / 111_320)
  const x = (w + e) / 2
  return [round([x, n]), round([x, n + lift])]
}

/** Draft dari geofence tersimpan (lingkaran tetap lingkaran kalau dibuat sebagai lingkaran). */
export function draftFromFeature(
  geometry: { type: string; coordinates: unknown },
  shape: { kind: string; center?: LngLat; radiusM?: number } | undefined,
): Draft | null {
  if (shape?.kind === 'circle' && shape.center && shape.radiusM)
    return { shape: 'circle', center: shape.center, radiusM: shape.radiusM, closed: true }
  const polys =
    geometry.type === 'MultiPolygon'
      ? (geometry.coordinates as LngLat[][][])
      : geometry.type === 'Polygon'
        ? [geometry.coordinates as LngLat[][]]
        : []
  // cuma ring luar tiap polygon (lubang tidak dipakai di site ini)
  const outers = polys.map((p) => (p[0] ? dedupeRing(p[0]) : [])).filter((r): r is LngLat[] => r.length >= 3)
  const [outer, ...rest] = outers
  if (!outer) return null
  const draft: Draft = { shape: 'polygon', ring: outer, closed: true }
  return rest.length ? { ...draft, others: rest } : draft
}

/**
 * Ring persegi dari dua sudut berlawanan (alat Persegi), sejajar sumbu. Dipakai untuk kotak
 * destination dan area berbentuk kotak, yang dengan alat polygon butuh 4 klik dan sudutnya tidak siku.
 */
export function rectRing(a: LngLat, b: LngLat): LngLat[] {
  return [
    [a[0], a[1]],
    [b[0], a[1]],
    [b[0], b[1]],
    [a[0], b[1]],
  ].map((p) => round(p as LngLat))
}

/** Batas titik ring geofence di API (`ringSchema`: 4 sampai 201 titik termasuk titik penutup). */
export const RING_MAX_POINTS = 200

/**
 * Ring dari goresan pensil (infra free draw). Disederhanakan sampai paling banyak `RING_MAX_POINTS`
 * titik: toleransi mulai ~1 m lalu dinaikkan dua kali tiap putaran sampai jumlah titiknya masuk batas.
 * Ring tetap terbuka (tanpa titik penutup), sama dengan draft lain. null kalau goresannya kurang dari
 * 3 titik. Hasil sederhana bisa saling silang: `selfIntersects` yang memperingatkan, server menolak.
 */
export function freehandRing(trace: LngLat[]): LngLat[] | null {
  if (trace.length < 3) return null
  let ring = trace.map(round)
  for (let tol = 0.00001; ring.length > RING_MAX_POINTS && tol < 0.01; tol *= 2) {
    const closed = [...ring, ring[0] as LngLat]
    const outer = (simplify(polygon([closed]), { tolerance: tol }).geometry.coordinates[0] ?? []) as LngLat[]
    if (outer.length < 4) break
    ring = outer.slice(0, -1).map(round)
  }
  return ring.length >= 3 ? ring.slice(0, RING_MAX_POINTS) : null
}

/** Batas titik garis jalan di API (`createRoadSchema`). */
export const ROAD_MAX_POINTS = 200

/**
 * Garis halus (Catmull-Rom) yang lewat semua titik klik. Ujung awal & akhir tetap persis titik asalnya
 * (titik tempel ke simpul tidak bergeser). Tiap bentang dipecah maks 8, total tidak lebih dari `max`.
 */
export function smoothLine(pts: LngLat[], max = ROAD_MAX_POINTS): LngLat[] {
  if (pts.length < 3) return pts
  const k = Math.max(1, Math.min(8, Math.floor((max - 1) / (pts.length - 1))))
  const out: LngLat[] = [pts[0] as LngLat]
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i] as LngLat
    const p2 = pts[i + 1] as LngLat
    const p0 = pts[i - 1] ?? p1
    const p3 = pts[i + 2] ?? p2
    for (let s = 1; s < k; s++) {
      const t = s / k
      const t2 = t * t
      const t3 = t2 * t
      const at = (j: 0 | 1) =>
        0.5 *
        (2 * p1[j] +
          (p2[j] - p0[j]) * t +
          (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 +
          (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)
      out.push(round([at(0), at(1)]))
    }
    out.push(p2)
  }
  return out
}

/** Luas kira-kira (m2) untuk ringkasan di form. */
export function areaM2(d: Draft): number {
  if (d.shape === 'circle') return Math.PI * d.radiusM * d.radiusM
  return [d.ring, ...(d.others ?? [])].reduce((s, r) => s + ringAreaM2(r), 0)
}

function ringAreaM2(ring: LngLat[]): number {
  if (ring.length < 3) return 0
  const lat0 = ((ring[0]?.[1] ?? 0) * Math.PI) / 180
  const kx = 111_320 * Math.cos(lat0)
  const ky = 110_540
  let s = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] ?? [0, 0]
    const b = ring[(i + 1) % ring.length] ?? [0, 0]
    s += a[0] * kx * (b[1] * ky) - b[0] * kx * (a[1] * ky)
  }
  return Math.abs(s / 2)
}

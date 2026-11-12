/**
 * Posisi unit sepanjang garis rute dan rambu yang perlu diumumkan di tablet
 * (toast ~200 m sebelum rambu). Lihat docs/06-design-system.md (toast rambu).
 */
import { dist, headingDeg, LocalProjection, SITE_ORIGIN, type XY } from './geo'

const DEFAULT_PROJ = new LocalProjection(SITE_ORIGIN)

/** Jarak sepanjang rute (atM), jarak samping (offM), dan arah potongan terdekat. null kalau < 2 titik. */
export function alongRoute(
  coords: readonly (readonly [number, number])[],
  lon: number,
  lat: number,
  proj: LocalProjection = DEFAULT_PROJ,
): { atM: number; offM: number; bearingDeg: number } | null {
  if (coords.length < 2) return null
  const p = proj.toXY(lon, lat)
  let best: { atM: number; offM: number; bearingDeg: number } | null = null
  let cum = 0
  let a = proj.toXY((coords[0] as [number, number])[0], (coords[0] as [number, number])[1])
  for (let i = 1; i < coords.length; i++) {
    const c = coords[i] as [number, number]
    const b: XY = proj.toXY(c[0], c[1])
    const len = dist(a, b)
    const t =
      len === 0
        ? 0
        : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)))
    const q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
    const off = dist(p, q)
    if (!best || off < best.offM) best = { atM: cum + t * len, offM: off, bearingDeg: headingDeg(a, b) }
    cum += len
    a = b
  }
  return best
}

export type RouteSignInput = { id: string; lon: number; lat: number; bearing: number | null }

const angleDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** Rambu yang ada di rute (dekat garis dan arahnya cocok), terurut sepanjang rute. */
export function signsOnRoute(
  coords: readonly (readonly [number, number])[],
  signs: readonly RouteSignInput[],
  maxOffM = 15,
  maxBearingDiff = 60,
): { id: string; atM: number }[] {
  const out: { id: string; atM: number }[] = []
  for (const s of signs) {
    const r = alongRoute(coords, s.lon, s.lat)
    if (!r || r.offM > maxOffM) continue
    if (s.bearing !== null && angleDiff(s.bearing, r.bearingDeg) > maxBearingDiff) continue
    out.push({ id: s.id, atM: r.atM })
  }
  return out.sort((x, y) => x.atM - y.atM)
}

export type CallStage = 'far' | 'near' | 'now'

const STAGES: CallStage[] = ['far', 'near', 'now']

/** Tahap pengumuman untuk jarak d ke manuver (spec Site Editor bagian 9). null = belum/tidak diumumkan. */
function stageFor(d: number): CallStage | null {
  if (d < 0) return null
  if (d <= 25) return 'now'
  if (d <= 100) return 'near'
  // far dilewati kalau pertama terlihat sudah < 120 m
  if (d > 120 && d <= 300) return 'far'
  return null
}

/**
 * Pengumuman pemandu arah yang jatuh tempo di posisi unit: paling banyak satu panggilan per update, langkah terdekat
 * dulu, tahap tertinggi;
 * tahap itu dan tahap di bawahnya ditandai di `done` (kunci `index:stage`), jadi jitter tidak mengulang.
 */
export function maneuverCalls(
  steps: readonly { atM: number }[],
  unitAtM: number,
  done: Set<string>,
): { index: number; stage: CallStage; distM: number }[] {
  // satu langkah per update (yang terdekat): langkah berikutnya diumumkan di update sesudahnya, tidak tertelan
  for (let index = 0; index < steps.length; index++) {
    const distM = (steps[index] as { atM: number }).atM - unitAtM
    const stage = stageFor(distM)
    if (!stage || done.has(`${index}:${stage}`)) continue
    for (const st of STAGES.slice(0, STAGES.indexOf(stage) + 1)) done.add(`${index}:${st}`)
    return [{ index, stage, distM }]
  }
  return []
}

/** Indeks langkah berikutnya di depan unit (sesudah semua lewat: langkah terakhir; tanpa langkah: -1). */
export function nextStep(steps: readonly { atM: number }[], unitAtM: number): number {
  const i = steps.findIndex((s) => s.atM - unitAtM >= 0)
  return i === -1 ? steps.length - 1 : i
}

/** Rambu di depan unit dalam `windowM` yang belum diumumkan. */
export function signsToAnnounce(
  route: readonly { id: string; atM: number }[],
  unitAtM: number,
  announced: ReadonlySet<string>,
  windowM = 200,
): { id: string; distM: number }[] {
  const out: { id: string; distM: number }[] = []
  for (const s of route) {
    const distM = s.atM - unitAtM
    if (distM > 0 && distM <= windowM && !announced.has(s.id)) out.push({ id: s.id, distM })
  }
  return out
}

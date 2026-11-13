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

/** Titik tiap `stepM` sepanjang garis rute (mulai 0), dengan arah potongannya. */
export function sampleRoute(
  coords: readonly (readonly [number, number])[],
  stepM = 10,
  proj: LocalProjection = DEFAULT_PROJ,
): { atM: number; lon: number; lat: number; bearingDeg: number }[] {
  const out: { atM: number; lon: number; lat: number; bearingDeg: number }[] = []
  let cum = 0
  let next = 0
  for (let i = 1; i < coords.length; i++) {
    const a0 = coords[i - 1] as [number, number]
    const b0 = coords[i] as [number, number]
    const a = proj.toXY(a0[0], a0[1])
    const b = proj.toXY(b0[0], b0[1])
    const len = dist(a, b)
    const bearingDeg = headingDeg(a, b)
    while (len > 0 && next <= cum + len) {
      const t = (next - cum) / len
      const [lon, lat] = proj.toLonLat(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y))
      out.push({ atM: next, lon, lat, bearingDeg })
      next += stepM
    }
    cum += len
  }
  return out
}

/**
 * Titik rute tempat batas speed turun dibanding batas sebelumnya yang diketahui (naik tidak diumumkan; batas pertama
 * = kondisi awal, tidak diumumkan). Batas baru yang tidak bertahan `minRunM` (simpang, ruas silang) diabaikan.
 */
export function limitDrops(
  samples: readonly { atM: number; limit: number | null }[],
  minRunM = 20,
): { atM: number; limit: number }[] {
  const out: { atM: number; limit: number }[] = []
  let cur: number | null = null
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] as { atM: number; limit: number | null }
    if (s.limit == null || s.limit === cur) continue
    let j = i
    while (j + 1 < samples.length && samples[j + 1]?.limit === s.limit) j++
    if (j < samples.length - 1 && (samples[j] as { atM: number }).atM - s.atM < minRunM) continue
    if (cur != null && s.limit < cur) out.push({ atM: s.atM, limit: s.limit })
    cur = s.limit
  }
  return out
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

/** Dua manuver lebih rapat dari ini digabung satu kalimat ("..., lalu belok kiri"). */
export const CHAIN_GAP_M = 100
/** Sesudah belok, manuver berikutnya lebih jauh dari ini: "Lurus terus X meter" sekali. */
export const STRAIGHT_AFTER_M = 150

/**
 * Satu pengumuman pemandu arah. `stage: 'straight'` = "Lurus terus `distM` meter" menuju langkah `index`.
 * `chain` = indeks langkah yang disebut di kalimat yang sama (lebih rapat dari CHAIN_GAP_M), null kalau tidak ada.
 */
export type ManeuverCall = {
  index: number
  stage: CallStage | 'straight'
  distM: number
  chain: number | null
}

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
 * Langkah yang rapat (< CHAIN_GAP_M) di belakang langkah lain sudah disebut lewat `chain`, jadi cuma dapat "sekarang".
 * Sesudah "sekarang" sebuah langkah dilewati dan langkah berikutnya > STRAIGHT_AFTER_M: satu "Lurus terus" (yang
 * sekaligus menggantikan "300 meter" langkah itu, supaya tidak dua kalimat berturut-turut).
 */
export function maneuverCalls(
  steps: readonly { atM: number }[],
  unitAtM: number,
  done: Set<string>,
): ManeuverCall[] {
  const at = (i: number) => (steps[i] as { atM: number }).atM
  const chained = (i: number) => i > 0 && at(i) - at(i - 1) < CHAIN_GAP_M
  const chain = (i: number) => (i + 1 < steps.length && chained(i + 1) ? i + 1 : null)
  // satu langkah per update (yang terdekat): langkah berikutnya diumumkan di update sesudahnya, tidak tertelan
  for (let index = 0; index < steps.length; index++) {
    const distM = at(index) - unitAtM
    if (
      index > 0 &&
      distM > STRAIGHT_AFTER_M &&
      unitAtM > at(index - 1) &&
      done.has(`${index - 1}:now`) &&
      !done.has(`${index}:straight`)
    ) {
      done.add(`${index}:straight`)
      if (distM <= 300) done.add(`${index}:far`)
      return [{ index, stage: 'straight', distM, chain: null }]
    }
    const stage = stageFor(distM)
    if (!stage || done.has(`${index}:${stage}`)) continue
    // 300/100 m langkah berikutnya baru sesudah langkah sebelumnya dilewati (tidak menyela "Belok ... sekarang")
    if (stage !== 'now' && index > 0 && unitAtM < at(index - 1)) continue
    for (const st of STAGES.slice(0, STAGES.indexOf(stage) + 1)) done.add(`${index}:${st}`)
    // sudah disebut di kalimat langkah sebelumnya ("..., lalu belok kiri"): tunggu "sekarang"
    if (stage !== 'now' && chained(index)) continue
    return [{ index, stage, distM, chain: chain(index) }]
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

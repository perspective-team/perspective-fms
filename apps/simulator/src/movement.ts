/**
 * Model gerak unit di sepanjang path: speed target dari grade & muatan, batas jalan/zona x kepatuhan
 * operator, jarak aman ke unit di depan, perlambatan tikungan, dan pengereman ke titik berhenti.
 * Lihat docs/07-simulator.md bagian 3.
 */
import { dist, nextCorner, type Path, type PathSeg, pointAt, type XY } from '@fms/domain'

export const ACCEL_LOADED = 0.35
export const ACCEL_EMPTY = 0.5
export const BRAKE = 0.8
export const BRAKE_HARD = 2.0

export type SpeedTable = Record<string, number>

/** Speed model (km/jam) sesuai grade (%) dan muatan, interpolasi linier sampai 8%. */
export function gradeSpeedKmh(
  speed: SpeedTable | undefined,
  gradePct: number,
  loaded: boolean,
  fallbackKmh: number,
): number {
  if (!speed) return fallbackKmh
  const flat = (loaded ? speed.loaded_flat : speed.empty_flat) ?? fallbackKmh
  if (gradePct >= 0) {
    const up = (loaded ? speed.loaded_up8 : speed.empty_up8) ?? flat
    return flat + ((up - flat) * Math.min(gradePct, 8)) / 8
  }
  // turunan > 2%: dibatasi speed aman turun
  const downMax = (loaded ? speed.down_loaded_max : speed.down_empty_max) ?? flat
  return gradePct < -2 ? Math.min(flat, downMax) : flat
}

export type MoveInput = {
  path: Path
  d: number
  v: number
  dt: number
  /** speed jelajah yang diinginkan (km/jam), sudah termasuk batas & kepatuhan */
  cruiseKmh: number
  /** titik berhenti (jarak di path), null = ujung path */
  stopAt: number | null
  /** jarak (di path yang sama) unit di depan, null kalau tidak ada */
  leaderD: number | null
  leaderStopped: boolean
  loaded: boolean
}

export type MoveResult = { d: number; v: number; arrived: boolean }

/** Satu langkah gerak (dt detik). */
export function step(m: MoveInput): MoveResult {
  const end = m.stopAt === null ? m.path.lengthM : Math.min(m.stopAt, m.path.lengthM)
  let stopD = end
  if (m.leaderD !== null) stopD = Math.min(stopD, m.leaderD - (m.leaderStopped ? 25 : 40))
  const remain = Math.max(0, stopD - m.d)

  let target = m.cruiseKmh / 3.6
  // rem ke titik berhenti
  target = Math.min(target, Math.sqrt(2 * BRAKE * remain))
  // tikungan di depan (60 m)
  const corner = nextCorner(m.path, m.d, 60)
  if (corner) target = Math.min(target, Math.sqrt((corner.kmh / 3.6) ** 2 + 2 * BRAKE * corner.distanceM))

  const accel = m.loaded ? ACCEL_LOADED : ACCEL_EMPTY
  let v = m.v
  if (target > v) v = Math.min(target, v + accel * m.dt)
  else v = Math.max(target, v - (v - target > 3 ? BRAKE_HARD : BRAKE) * m.dt)
  let d = m.d + v * m.dt
  if (d >= stopD) {
    d = Math.max(m.d, stopD)
    v = 0
  }
  return { d, v: v < 0.05 ? 0 : v, arrived: d >= end - 0.5 }
}

/** Path lurus antar dua titik (dipakai dozer & manuver kecil). */
export function straightPath(id: string, a: XY, b: XY, seg: Partial<PathSeg> = {}): Path {
  const length = dist(a, b)
  const s: PathSeg = { edgeId: '', road: '', kind: 'access', speedLimitKmh: 15, gradePct: 0, ...seg }
  return {
    id,
    pts: [a, b],
    cum: [0, length],
    segs: [s],
    lengthM: length,
    cornerKmh: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
    fromNode: '',
    toNode: '',
    edges: [],
  }
}

/**
 * Gabungkan potongan path sekarang (dari posisi d menuju ujung `towardEnd`) dengan path berikutnya,
 * supaya unit belok/putar balik tanpa lompat posisi.
 */
export function splicePath(id: string, cur: Path, d: number, towardEnd: boolean, next: Path | null): Path {
  const pts: XY[] = []
  const segs: PathSeg[] = []
  const here = pointAt(cur, d)
  pts.push({ x: here.x, y: here.y })
  if (towardEnd) {
    for (let i = here.segIndex + 1; i < cur.pts.length; i++) {
      pts.push(cur.pts[i] as XY)
      segs.push(cur.segs[i - 1] as PathSeg)
    }
  } else {
    for (let i = here.segIndex; i >= 0; i--) {
      pts.push(cur.pts[i] as XY)
      const s = cur.segs[i] as PathSeg
      segs.push({ ...s, gradePct: -s.gradePct })
    }
  }
  if (next) {
    for (let i = 1; i < next.pts.length; i++) {
      pts.push(next.pts[i] as XY)
      segs.push(next.segs[i - 1] as PathSeg)
    }
  }
  // buang titik kembar
  const P: XY[] = []
  const S: PathSeg[] = []
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as XY
    const prev = P[P.length - 1]
    if (prev && dist(prev, p) < 0.01) continue
    if (P.length > 0) S.push(segs[i - 1] ?? (segs[segs.length - 1] as PathSeg))
    P.push(p)
  }
  if (P.length === 1) P.push({ x: P[0]?.x ?? 0, y: (P[0]?.y ?? 0) + 0.01 })
  if (S.length === 0) S.push(cur.segs[0] as PathSeg)
  const cum = [0]
  for (let i = 1; i < P.length; i++) cum.push((cum[i - 1] as number) + dist(P[i - 1] as XY, P[i] as XY))
  return {
    id,
    pts: P,
    cum,
    segs: S,
    lengthM: cum[cum.length - 1] ?? 0,
    cornerKmh: P.map(() => Number.POSITIVE_INFINITY),
    fromNode: towardEnd ? cur.toNode : cur.fromNode,
    toNode: next?.toNode ?? (towardEnd ? cur.toNode : cur.fromNode),
    edges: [],
  }
}

/** Tambah satu segmen lurus dari ujung path ke titik `p` (mis. lokasi breakdown di luar node). */
export function appendPoint(id: string, path: Path, p: XY): Path {
  const last = path.pts[path.pts.length - 1] as XY
  const extra = dist(last, p)
  if (extra < 1) return path
  const seg: PathSeg = {
    ...(path.segs[path.segs.length - 1] ?? { edgeId: '', road: '', kind: 'access', gradePct: 0 }),
    speedLimitKmh: 20,
  } as PathSeg
  return {
    ...path,
    id,
    pts: [...path.pts, p],
    cum: [...path.cum, path.lengthM + extra],
    segs: [...path.segs, seg],
    lengthM: path.lengthM + extra,
    cornerKmh: [...path.cornerKmh, Number.POSITIVE_INFINITY],
    toNode: '',
  }
}

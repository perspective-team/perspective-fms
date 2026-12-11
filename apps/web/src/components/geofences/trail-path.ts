import type { FeatureCollection } from 'geojson'
import { distanceM, type LngLat } from './draw'

/** Ruas jejak (2 titik) + ujung yang dipakai bersama ruas lain, untuk menelusuri jalur saat hover. */
export type TrailIndex = {
  maxN: number
  lines: { a: LngLat; b: LngLat; n: number }[]
  ends: Map<string, number[]>
}

const key = (p: LngLat) => `${p[0]},${p[1]}`

export function indexTrail(fc: FeatureCollection | null | undefined): TrailIndex {
  const lines: TrailIndex['lines'] = []
  const ends = new Map<string, number[]>()
  let maxN = 0
  for (const f of fc?.features ?? []) {
    if (f.geometry.type !== 'LineString') continue
    const [a, b] = f.geometry.coordinates as LngLat[]
    const n = Number(f.properties?.n ?? 0)
    if (!a || !b) continue
    const i = lines.push({ a, b, n }) - 1
    maxN = Math.max(maxN, n)
    for (const k of [key(a), key(b)]) {
      const list = ends.get(k)
      if (list) list.push(i)
      else ends.set(k, [i])
    }
  }
  return { maxN, lines, ends }
}

/**
 * Jalur yang disorot: ruas `start` lalu ruas tersambung yang ramainya mirip (0,5 sampai 2 kali),
 * supaya satu koridor terbaca utuh tanpa menyebar ke seluruh jaringan. Maksimal `max` ruas.
 */
export function trailPath(ix: TrailIndex, start: number, max = 400): number[] {
  const s = ix.lines[start]
  if (!s) return []
  const lo = s.n * 0.5
  const hi = s.n * 2
  const seen = new Set([start])
  const queue = [start]
  for (let q = 0; q < queue.length && seen.size < max; q++) {
    const l = ix.lines[queue[q] as number]
    if (!l) continue
    for (const k of [key(l.a), key(l.b)]) {
      for (const j of ix.ends.get(k) ?? []) {
        const n = ix.lines[j]?.n ?? 0
        if (seen.has(j) || n < lo || n > hi || seen.size >= max) continue
        seen.add(j)
        queue.push(j)
      }
    }
  }
  return [...seen]
}

export function pathLengthM(ix: TrailIndex, ids: number[]): number {
  return ids.reduce((sum, i) => {
    const l = ix.lines[i]
    return l ? sum + distanceM(l.a, l.b) : sum
  }, 0)
}

/** Ramai/sedang/sepi pakai skala ln yang sama dengan tebal garis jejak. */
export function trafficLevel(n: number, maxN: number): 'busy' | 'medium' | 'quiet' {
  if (maxN <= 1) return 'quiet'
  const r = Math.log(n) / Math.log(maxN)
  return r >= 0.66 ? 'busy' : r >= 0.33 ? 'medium' : 'quiet'
}

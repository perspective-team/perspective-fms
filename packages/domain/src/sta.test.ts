import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { dist, LocalProjection, SITE_ORIGIN, type XY } from './geo'
import { chainOffsetAt, chainRoad, type StaSegment, staPoints } from './sta'

const dir = fileURLToPath(new URL('../../../data/site/', import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(dir + f, 'utf8'))
type F = { properties: Record<string, unknown>; geometry: { coordinates: unknown } }
const all: StaSegment[] = (read('road-network.geojson').features as F[]).map((f) => ({
  id: f.properties.id as string,
  road: f.properties.road as string,
  from_node: f.properties.from_node as string,
  to_node: f.properties.to_node as string,
  coordinates: f.geometry.coordinates as [number, number][],
}))
const hr01 = all.filter((s) => s.road === 'HR-01')
const markers = (read('km-markers.geojson').features as F[]).map((f) => ({
  road: f.properties.road as string,
  km: f.properties.km as number,
  coordinates: f.geometry.coordinates as [number, number],
}))
const proj = new LocalProjection(SITE_ORIGIN)
const xy = (c: readonly [number, number]): XY => proj.toXY(c[0], c[1])
const lengthOf = (c: readonly (readonly [number, number])[]) => {
  let m = 0
  for (let i = 1; i < c.length; i++) m += dist(xy(c[i - 1] as [number, number]), xy(c[i] as [number, number]))
  return m
}
const seg = (id: string) => hr01.find((s) => s.id === id) as StaSegment

describe('chainRoad', () => {
  it('HR-01 satu rantai dari ROM, E01..E07 berurutan', () => {
    const chains = chainRoad(hr01)
    expect(chains).toHaveLength(1)
    const c = chains[0]
    expect(c?.startNode).toBe('ROM')
    expect(c?.items.map((i) => i.id)).toEqual(['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07'])
    expect(c?.items.every((i) => !i.reversed)).toBe(true)
    expect(c?.items[1]?.startM).toBeCloseTo(lengthOf(seg('E01').coordinates), 0)
  })

  it('urutan acak dan ruas terbalik tetap sama, yang terbalik ditandai', () => {
    const e03 = seg('E03')
    const flipped: StaSegment = {
      ...e03,
      from_node: e03.to_node,
      to_node: e03.from_node,
      coordinates: [...e03.coordinates].reverse(),
    }
    const shuffled = [seg('E06'), seg('E02'), flipped, seg('E07'), seg('E01'), seg('E05'), seg('E04')]
    const c = chainRoad(shuffled)[0]
    expect(c?.items.map((i) => i.id)).toEqual(['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07'])
    expect(c?.items.find((i) => i.id === 'E03')?.reversed).toBe(true)
    expect(c?.items.filter((i) => i.reversed)).toHaveLength(1)
  })
})

describe('staPoints', () => {
  it('mulai STA 0+000 di ROM dan cocok dengan patok KM (20 m)', () => {
    const pts = staPoints(hr01)
    const first = pts[0]
    expect(first?.label).toBe('STA 0+000')
    const rom = seg('E01').coordinates[0] as [number, number]
    expect(dist(xy([first?.lon ?? 0, first?.lat ?? 0]), xy(rom))).toBeLessThan(0.5)
    for (const k of markers.filter((m) => m.road === 'HR-01')) {
      const p = pts.find((x) => x.m === Math.round(k.km * 1000))
      expect(p, `STA di KM ${k.km}`).toBeDefined()
      expect(dist(xy([p?.lon ?? 0, p?.lat ?? 0]), xy(k.coordinates))).toBeLessThan(20)
    }
    expect(pts.find((p) => p.m === 100)?.m100).toBe(true)
    expect(pts.find((p) => p.m === 150)?.m100).toBe(false)
  })

  it('rot: sudut label searah jalan, selalu tegak (-90 sampai 90)', () => {
    const pts = staPoints(hr01)
    for (const p of pts) {
      expect(p.rot).toBeGreaterThanOrEqual(-90)
      expect(p.rot).toBeLessThan(90)
    }
    // E01 dari ROM ke barat laut (lon turun, lat naik): searah jalan = sedikit miring dari horizontal
    expect(Math.abs(pts[1]?.rot ?? 99)).toBeLessThan(45)
  })

  it('tidak bergeser setelah ruas dipecah', () => {
    const e05 = seg('E05')
    const mid = Math.floor(e05.coordinates.length / 2)
    const a: StaSegment = { ...e05, to_node: 'N-001', coordinates: e05.coordinates.slice(0, mid + 1) }
    const b: StaSegment = { ...e05, id: 'E-001', from_node: 'N-001', coordinates: e05.coordinates.slice(mid) }
    const before = staPoints(hr01)
    const after = staPoints([...hr01.filter((s) => s.id !== 'E05'), a, b])
    expect(after.map((p) => p.label)).toEqual(before.map((p) => p.label))
    for (let i = 0; i < before.length; i++) {
      const p = before[i]
      const q = after[i]
      expect(dist(xy([p?.lon ?? 0, p?.lat ?? 0]), xy([q?.lon ?? 0, q?.lat ?? 0]))).toBeLessThan(0.5)
    }
  })

  it('ruas nonaktif tidak punya titik, label ruas berikutnya tetap', () => {
    const before = staPoints(hr01)
    const after = staPoints(hr01.map((s) => (s.id === 'E03' ? { ...s, active: false } : s)))
    expect(after.some((p) => p.segmentId === 'E03')).toBe(false)
    const onE04 = (xs: typeof before) => xs.filter((p) => p.segmentId === 'E04').map((p) => p.label)
    expect(onE04(after)).toEqual(onE04(before))
    expect(onE04(after).length).toBeGreaterThan(0)
  })
})

describe('chainOffsetAt', () => {
  it('offset di E02 = panjang E01 + offset', () => {
    const v = chainOffsetAt(hr01, 'E02', 100)
    expect(v).not.toBeNull()
    expect(Math.abs((v ?? 0) - (lengthOf(seg('E01').coordinates) + 100))).toBeLessThan(0.5)
    expect(chainOffsetAt(hr01, 'TIDAK_ADA', 10)).toBeNull()
  })
})

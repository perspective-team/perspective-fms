import { describe, expect, it } from 'vitest'
import {
  areaM2,
  bboxCorners,
  distanceM,
  handleCorners,
  type LngLat,
  ringCenter,
  scaleFactor,
  scaleRing,
  smoothLine,
  translateRing,
} from './draw'

const sq: LngLat[] = [
  [117, -1],
  [117.001, -1],
  [117.001, -0.999],
  [117, -0.999],
]
const area = (ring: LngLat[]) => areaM2({ shape: 'polygon', ring, closed: true })

describe('skala dan geser polygon', () => {
  it('translateRing menggeser semua titik', () => {
    expect(translateRing(sq, 0.001, 0)[0]).toEqual([117.001, -1])
  })

  it('bboxCorners dan ringCenter', () => {
    expect(bboxCorners(sq)).toEqual(sq)
    expect(ringCenter(sq)).toEqual([117.0005, -0.9995])
  })

  it('scaleRing x2 menggandakan luas 4 kali, titik tengah tetap', () => {
    const c = ringCenter(sq)
    const big = scaleRing(sq, c, 2)
    expect(area(big) / area(sq)).toBeCloseTo(4, 2)
    expect(ringCenter(big)[0]).toBeCloseTo(c[0], 6)
    expect(ringCenter(big)[1]).toBeCloseTo(c[1], 6)
  })

  it('scaleRing tidak membalik atau menghilangkan bentuk', () => {
    const tiny = scaleRing(sq, ringCenter(sq), -3)
    expect(area(tiny)).toBeGreaterThan(0)
    expect(tiny[1]?.[0]).toBeGreaterThan(tiny[0]?.[0] ?? 0)
  })

  it('pegangan sudut di luar kotak batas, tidak menimpa titik sudut persegi', () => {
    const h = handleCorners(sq)
    expect(h).toHaveLength(4)
    for (const [i, p] of h.entries()) {
      expect(p).not.toEqual(sq[i])
      expect(distanceM(p, sq[i] as LngLat)).toBeGreaterThan(5)
    }
    expect(h[0]?.[0]).toBeLessThan(117)
    expect(h[2]?.[1]).toBeGreaterThan(-0.999)
  })

  it('smoothLine: ujung persis, lewat titik klik, jumlah titik wajar', () => {
    const pts: LngLat[] = [
      [116.85, -0.62],
      [116.851, -0.619],
      [116.853, -0.6195],
      [116.854, -0.618],
    ]
    const s = smoothLine(pts)
    expect(s[0]).toBe(pts[0])
    expect(s[s.length - 1]).toBe(pts[3])
    expect(s).toHaveLength(3 * 8 + 1)
    // titik klik tengah tetap dilewati
    expect(s[8]).toEqual(pts[1])
    expect(s[16]).toEqual(pts[2])
    // tidak melenceng jauh: semua titik dalam kotak batas + 30 m
    const [sw, , ne] = bboxCorners(pts) as [LngLat, LngLat, LngLat]
    for (const p of s) {
      expect(p[0]).toBeGreaterThan(sw[0] - 0.0003)
      expect(p[0]).toBeLessThan(ne[0] + 0.0003)
    }
  })

  it('smoothLine: 2 titik tetap lurus, banyak titik tidak lewat batas API', () => {
    const two: LngLat[] = [
      [116.85, -0.62],
      [116.86, -0.61],
    ]
    expect(smoothLine(two)).toEqual(two)
    const many = Array.from(
      { length: 60 },
      (_, i) => [116.82 + i * 0.001, -0.62 + (i % 2) * 0.0005] as LngLat,
    )
    const s = smoothLine(many)
    expect(s.length).toBeLessThanOrEqual(200)
    expect(s.length).toBeGreaterThan(many.length)
    expect(s[0]).toBe(many[0])
    expect(s[s.length - 1]).toBe(many[59])
  })

  it('scaleFactor dari jarak ke titik tengah', () => {
    expect(scaleFactor([117, -1], [117.001, -1], [117.002, -1])).toBeCloseTo(2, 3)
    expect(scaleFactor([117, -1], [117, -1], [117.002, -1])).toBe(1)
  })
})

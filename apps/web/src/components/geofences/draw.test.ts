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

  it('scaleFactor dari jarak ke titik tengah', () => {
    expect(scaleFactor([117, -1], [117.001, -1], [117.002, -1])).toBeCloseTo(2, 3)
    expect(scaleFactor([117, -1], [117, -1], [117.002, -1])).toBe(1)
  })
})

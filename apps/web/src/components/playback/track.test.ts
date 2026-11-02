import { describe, expect, it } from 'vitest'
import { nearestPoint, type TrackPoint, trackLines } from './track'

const pt = (t: number, lon: number, spd: number): TrackPoint => ({ t: t * 1000, lon, lat: -1, spd, hdg: 0 })

describe('trackLines', () => {
  it('menggabung segmen berurutan dengan bucket speed sama', () => {
    const pts = [
      pt(0, 117, 30),
      pt(5, 117.0001, 30),
      pt(10, 117.0002, 30),
      pt(15, 117.0003, 2),
      pt(20, 117.0004, 2),
    ]
    const lines = trackLines(pts)
    expect(lines).toHaveLength(2)
    expect(lines.map((f) => f.properties?.b)).toEqual([3, 0])
    expect(lines[0]?.geometry).toMatchObject({
      coordinates: [
        [117, -1],
        [117.0001, -1],
        [117.0002, -1],
      ],
    })
    expect(lines[1]?.geometry).toMatchObject({
      coordinates: [
        [117.0002, -1],
        [117.0003, -1],
        [117.0004, -1],
      ],
    })
  })

  it('memutus garis saat jeda data lebih dari 60 detik atau lompatan posisi', () => {
    const pts = [
      pt(0, 117, 30),
      pt(5, 117.0001, 30),
      pt(100, 117.0002, 30),
      pt(105, 117.0003, 30),
      pt(110, 118, 30),
    ]
    expect(trackLines(pts)).toHaveLength(2)
  })
})

describe('nearestPoint', () => {
  const pts = [pt(0, 1, 0), pt(5, 2, 0), pt(10, 3, 0)]
  it('memilih titik dengan waktu terdekat', () => {
    expect(nearestPoint(pts, 3_000)?.lon).toBe(2)
    expect(nearestPoint(pts, 2_000)?.lon).toBe(1)
    expect(nearestPoint(pts, -50_000)?.lon).toBe(1)
    expect(nearestPoint(pts, 99_000)?.lon).toBe(3)
    expect(nearestPoint([], 0)).toBeUndefined()
  })
})

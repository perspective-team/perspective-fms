import { describe, expect, it } from 'vitest'
import { alongRoute, signsOnRoute, signsToAnnounce } from './along'
import { LocalProjection, SITE_ORIGIN } from './geo'

const proj = new LocalProjection(SITE_ORIGIN)
const at = (x: number, y = 0) => proj.toLonLat(x, y)
// garis lurus 1 km barat ke timur
const line: [number, number][] = [at(0), at(400), at(1000)]

describe('alongRoute', () => {
  it('posisi, jarak samping, dan arah potongan terdekat', () => {
    const [lon, lat] = at(300, 12)
    const r = alongRoute(line, lon, lat)
    expect(r?.atM ?? -1).toBeCloseTo(300, 0)
    expect(Math.abs((r?.offM ?? 0) - 12)).toBeLessThan(0.5)
    expect(Math.abs((r?.bearingDeg ?? 0) - 90)).toBeLessThan(1)
  })

  it('titik sebelum awal dijepit ke 0', () => {
    const [lon, lat] = at(-50, 0)
    expect(alongRoute(line, lon, lat)?.atM).toBe(0)
  })

  it('kurang dari 2 titik = null', () => {
    expect(alongRoute([at(0)], 0, 0)).toBeNull()
  })
})

describe('signsOnRoute', () => {
  const [lon, lat] = at(500, 3)
  it('arah cocok atau dua arah ikut, arah lawan dan jauh dibuang, terurut', () => {
    const [flon, flat] = at(500, 25)
    const [blon, blat] = at(200, 0)
    const r = signsOnRoute(line, [
      { id: 'kanan', lon, lat, bearing: 90 },
      { id: 'lawan', lon, lat, bearing: 270 },
      { id: 'dua', lon: blon, lat: blat, bearing: null },
      { id: 'jauh', lon: flon, lat: flat, bearing: null },
    ])
    expect(r.map((s) => s.id)).toEqual(['dua', 'kanan'])
    expect(r[1]?.atM ?? 0).toBeCloseTo(500, 0)
  })
})

describe('signsToAnnounce', () => {
  const route = [
    { id: 's400', atM: 400 },
    { id: 's900', atM: 900 },
  ]
  it('rambu dalam 200 m di depan', () => {
    expect(signsToAnnounce(route, 250, new Set())).toEqual([{ id: 's400', distM: 150 }])
  })
  it('sudah dilewati = tidak', () => {
    expect(signsToAnnounce(route, 450, new Set())).toEqual([])
  })
  it('sudah diumumkan = tidak lagi', () => {
    expect(signsToAnnounce(route, 250, new Set(['s400']))).toEqual([])
  })
  it('batas jendela 200 m', () => {
    expect(signsToAnnounce(route, 199, new Set())).toEqual([])
    expect(signsToAnnounce(route, 200, new Set())).toEqual([{ id: 's400', distM: 200 }])
  })
})

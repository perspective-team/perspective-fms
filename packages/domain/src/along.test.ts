import { describe, expect, it } from 'vitest'
import { alongRoute, maneuverCalls, nextStep, signsOnRoute, signsToAnnounce } from './along'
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

describe('maneuverCalls', () => {
  const steps = [{ atM: 400 }, { atM: 800 }]
  const walk = (from: number, to: number, by: number, done = new Set<string>()) => {
    const out: string[] = []
    for (let p = from; by > 0 ? p <= to : p >= to; p += by)
      for (const c of maneuverCalls(steps, p, done)) out.push(`${c.index}:${c.stage}`)
    return out
  }

  it('jalan 0 sampai 1000 m: far, near, now sekali per langkah', () => {
    expect(walk(0, 1000, 8)).toEqual(['0:far', '0:near', '0:now', '1:far', '1:near', '1:now'])
  })

  it('pertama terlihat 110 m: tanpa far', () => {
    expect(walk(290, 420, 8).slice(0, 2)).toEqual(['0:near', '0:now'])
  })

  it('pertama terlihat 90 m: near saja lalu now', () => {
    const done = new Set<string>()
    expect(maneuverCalls(steps, 310, done).map((c) => c.stage)).toEqual(['near'])
    expect(maneuverCalls(steps, 380, done).map((c) => c.stage)).toEqual(['now'])
  })

  it('jitter di 300 m cuma sekali', () => {
    const done = new Set<string>()
    const n = [99, 101, 99, 101].flatMap((p) => maneuverCalls(steps, p, done)).length
    expect(n).toBe(1)
  })

  it('langkah yang sudah lewat tidak diumumkan lagi', () => {
    const done = new Set<string>()
    walk(0, 420, 8, done)
    expect(maneuverCalls(steps, 395, done)).toEqual([])
  })

  it('dua langkah jatuh tempo bersamaan: yang terdekat dulu, berikutnya di update sesudahnya', () => {
    const close = [{ atM: 90 }, { atM: 250 }]
    const done = new Set<string>()
    expect(maneuverCalls(close, 0, done)).toEqual([{ index: 0, stage: 'near', distM: 90 }])
    expect(maneuverCalls(close, 0, done)).toEqual([{ index: 1, stage: 'far', distM: 250 }])
  })

  it('simpang 10 m sebelum tiba: sekarang belok tidak tertelan tiba', () => {
    const end = [{ atM: 490 }, { atM: 500 }]
    const done = new Set<string>()
    const said: string[] = []
    for (let p = 470; p <= 500; p += 8)
      for (const c of maneuverCalls(end, p, done)) said.push(`${c.index}:${c.stage}`)
    expect(said).toContain('0:now')
    expect(said).toContain('1:now')
  })

  it('jarak dikembalikan', () => {
    expect(maneuverCalls(steps, 150, new Set())).toEqual([{ index: 0, stage: 'far', distM: 250 }])
  })
})

describe('nextStep', () => {
  const steps = [{ atM: 400 }, { atM: 800 }]
  it('langkah pertama di depan, sesudah semua lewat = terakhir', () => {
    expect(nextStep(steps, 0)).toBe(0)
    expect(nextStep(steps, 400)).toBe(0)
    expect(nextStep(steps, 401)).toBe(1)
    expect(nextStep(steps, 900)).toBe(1)
    expect(nextStep([], 0)).toBe(-1)
  })
})

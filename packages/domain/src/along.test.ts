import { describe, expect, it } from 'vitest'
import {
  alongRoute,
  limitDrops,
  maneuverCalls,
  nextStep,
  sampleRoute,
  signsOnRoute,
  signsToAnnounce,
} from './along'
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

describe('sampleRoute', () => {
  it('titik tiap 10 m sepanjang garis, arah potongan ikut', () => {
    const s = sampleRoute(line, 10)
    // 1000 m: titik 0 sampai 990 (+ 1000 kalau panjang hasil proyeksi tepat 1000)
    expect(s.length).toBeGreaterThanOrEqual(100)
    expect(s[45]?.atM).toBe(450)
    const back = alongRoute(line, s[45]?.lon ?? 0, s[45]?.lat ?? 0)
    expect(back?.atM ?? 0).toBeCloseTo(450, 0)
    expect(Math.abs((s[45]?.bearingDeg ?? 0) - 90)).toBeLessThan(1)
  })
})

describe('limitDrops', () => {
  const prof = (...parts: [number | null, number][]) => {
    const out: { atM: number; limit: number | null }[] = []
    let at = 0
    for (const [limit, lenM] of parts)
      for (let d = 0; d < lenM; d += 10) {
        out.push({ atM: at, limit })
        at += 10
      }
    return out
  }
  it('batas turun diumumkan di titik awalnya, naik tidak', () => {
    expect(limitDrops(prof([40, 300], [20, 200], [40, 300], [30, 100]))).toEqual([
      { atM: 300, limit: 20 },
      { atM: 800, limit: 30 },
    ])
  })
  it('batas pertama bukan penurunan', () => {
    expect(limitDrops(prof([20, 100], [40, 100]))).toEqual([])
  })
  it('kedip pendek di simpang diabaikan', () => {
    expect(limitDrops(prof([40, 300], [20, 10], [40, 300]))).toEqual([])
  })
  it('celah tanpa data dilewati, dibanding batas terakhir yang diketahui', () => {
    expect(limitDrops(prof([40, 200], [null, 50], [30, 200]))).toEqual([{ atM: 250, limit: 30 }])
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

  it('jalan 0 sampai 1000 m: far, near, now sekali per langkah, lurus terus sesudah belok', () => {
    expect(walk(0, 1000, 8)).toEqual(['0:far', '0:near', '0:now', '1:straight', '1:far', '1:near', '1:now'])
  })

  it('lurus terus: jarak ke langkah berikutnya, sekali, menggantikan 300 m kalau sudah dekat', () => {
    const s = [{ atM: 100 }, { atM: 350 }]
    const done = new Set<string>()
    const calls = []
    for (let p = 80; p <= 360; p += 8) calls.push(...maneuverCalls(s, p, done))
    expect(calls.map((c) => `${c.index}:${c.stage}`)).toEqual(['0:now', '1:straight', '1:near', '1:now'])
    expect(calls[1]?.distM).toBeCloseTo(246, 0)
  })

  it('langkah berikutnya <= 150 m sesudah belok: tanpa lurus terus', () => {
    const s = [{ atM: 100 }, { atM: 240 }]
    const done = new Set<string>()
    const said: string[] = []
    for (let p = 80; p <= 250; p += 8)
      for (const c of maneuverCalls(s, p, done)) said.push(`${c.index}:${c.stage}`)
    expect(said).not.toContain('1:straight')
    expect(said).toContain('1:now')
  })

  it('belum pernah "sekarang" (mulai di tengah rute): tanpa lurus terus', () => {
    expect(maneuverCalls(steps, 420, new Set()).map((c) => c.stage)).not.toContain('straight')
  })

  it('dua manuver < 100 m: satu kalimat, langkah kedua cuma sekarang', () => {
    const s = [{ atM: 400 }, { atM: 460 }, { atM: 900 }]
    const done = new Set<string>()
    const calls = []
    for (let p = 0; p <= 456; p += 8) calls.push(...maneuverCalls(s, p, done))
    expect(calls.map((c) => `${c.index}:${c.stage}:${c.chain}`)).toEqual([
      '0:far:1',
      '0:near:1',
      '0:now:1',
      '1:now:null',
    ])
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

  it('langkah berikutnya menunggu langkah sekarang dilewati', () => {
    const close = [{ atM: 90 }, { atM: 250 }]
    const done = new Set<string>()
    expect(maneuverCalls(close, 0, done)).toEqual([{ index: 0, stage: 'near', distM: 90, chain: null }])
    expect(maneuverCalls(close, 0, done)).toEqual([])
    expect(maneuverCalls(close, 70, done).map((c) => `${c.index}:${c.stage}`)).toEqual(['0:now'])
    expect(maneuverCalls(close, 95, done).map((c) => `${c.index}:${c.stage}`)).toEqual(['1:straight'])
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
    expect(maneuverCalls(steps, 150, new Set())).toEqual([
      { index: 0, stage: 'far', distM: 250, chain: null },
    ])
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

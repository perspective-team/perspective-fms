import { describe, expect, it } from 'vitest'
import {
  angleOf,
  areaM2,
  bboxCorners,
  type Draft,
  dedupeRing,
  distanceM,
  draftFromFeature,
  freehandRing,
  handleCorners,
  type LngLat,
  rectRing,
  ringCenter,
  rotateHandle,
  rotateRing,
  scaleFactor,
  scaleRing,
  selfIntersects,
  smoothLine,
  snapAngle,
  stopNodeOptions,
  swapRing,
  toPolygon,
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

describe('MultiPolygon (kotak destination di dua jalan masuk)', () => {
  const sq2 = translateRing(sq, 0.002, 0)
  const close = (r: LngLat[]) => [...r, r[0] as LngLat]
  const multi = { type: 'MultiPolygon', coordinates: [[close(sq)], [close(sq2)]] }

  it('draft memuat semua polygon, simpan tetap MultiPolygon utuh', () => {
    const d = draftFromFeature(multi, undefined)
    expect(d).toEqual({ shape: 'polygon', ring: sq, closed: true, others: [sq2] })
    expect(toPolygon(d as Draft)).toEqual(multi)
    expect(areaM2(d as Draft)).toBeCloseTo(2 * area(sq), 3)
  })

  it('swapRing menukar ring aktif, polygon lain tidak hilang', () => {
    const d = draftFromFeature(multi, undefined) as Draft
    const s = swapRing(d, 0)
    expect(s).toEqual({ shape: 'polygon', ring: sq2, closed: true, others: [sq] })
    expect(swapRing(d, 5)).toBe(d)
  })

  it('Polygon biasa tetap Polygon', () => {
    const d = draftFromFeature({ type: 'Polygon', coordinates: [close(sq)] }, undefined) as Draft
    expect(d).toEqual({ shape: 'polygon', ring: sq, closed: true })
    expect(toPolygon(d)?.type).toBe('Polygon')
  })
})

describe('stopNodeOptions', () => {
  it('simpul di dalam dulu, lalu yang <= 20 m; yang jauh dibuang', () => {
    const area = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [117, -1],
          [117.001, -1],
          [117.001, -1.001],
          [117, -1.001],
          [117, -1],
        ],
      ],
    }
    const out = stopNodeOptions(area, [
      { id: 'FAR', name: 'Jauh', coordinates: [117.0015, -1.0005] },
      { id: 'NEAR', name: 'Dekat', coordinates: [117.00109, -1.0005] },
      { id: 'IN', name: 'Dalam', coordinates: [117.0005, -1.0005] },
    ])
    expect(out.map((n) => n.id)).toEqual(['IN', 'NEAR'])
    expect(out[0]?.distM).toBe(0)
    expect(out[1]?.distM).toBeGreaterThan(5)
    expect(out[1]?.distM).toBeLessThanOrEqual(20)
  })
})

describe('freehandRing', () => {
  it('goresan di bawah 3 titik: null', () => {
    expect(freehandRing([[116.84, -0.61]])).toBeNull()
    expect(
      freehandRing([
        [116.84, -0.61],
        [116.841, -0.61],
      ]),
    ).toBeNull()
  })

  it('goresan pendek dibiarkan apa adanya, ring tetap terbuka', () => {
    const trace: LngLat[] = [
      [116.84, -0.61],
      [116.841, -0.61],
      [116.841, -0.611],
      [116.84, -0.611],
    ]
    const ring = freehandRing(trace) as LngLat[]
    expect(ring).toHaveLength(4)
    expect(ring[0]).not.toEqual(ring[ring.length - 1])
  })

  it('goresan panjang disederhanakan sampai batas titik API', () => {
    // lingkaran 600 titik: lebih dari batas 200, bentuknya tetap lingkaran sesudah disederhanakan
    const trace: LngLat[] = Array.from({ length: 600 }, (_, i) => {
      const a = (i / 600) * 2 * Math.PI
      return [116.84 + 0.002 * Math.cos(a), -0.61 + 0.002 * Math.sin(a)] as LngLat
    })
    const ring = freehandRing(trace)
    expect(ring).not.toBeNull()
    expect((ring as LngLat[]).length).toBeLessThanOrEqual(200)
    expect((ring as LngLat[]).length).toBeGreaterThanOrEqual(3)
  })
})

describe('rectRing', () => {
  it('empat sudut siku dari dua sudut berlawanan, ring terbuka', () => {
    const ring = rectRing([116.84, -0.611], [116.841, -0.61])
    expect(ring).toEqual([
      [116.84, -0.611],
      [116.841, -0.611],
      [116.841, -0.61],
      [116.84, -0.61],
    ])
  })

  it('arah tarikan terbalik tetap menghasilkan persegi yang sama bentuknya', () => {
    const a = rectRing([116.84, -0.611], [116.841, -0.61])
    const b = rectRing([116.841, -0.61], [116.84, -0.611])
    expect(new Set(b.map(String))).toEqual(new Set(a.map(String)))
  })
})

describe('putar geofence', () => {
  const sq: LngLat[] = [
    [116.84, -0.61],
    [116.841, -0.61],
    [116.841, -0.609],
    [116.84, -0.609],
  ]
  const c = ringCenter(sq)

  it('putar 90 derajat: luas dan jarak ke tengah tetap, titik timur pindah ke utara', () => {
    const r = rotateRing(sq, c, Math.PI / 2)
    expect(areaM2({ shape: 'polygon', ring: r, closed: true })).toBeCloseTo(
      areaM2({ shape: 'polygon', ring: sq, closed: true }),
      -1,
    )
    for (let i = 0; i < sq.length; i++)
      expect(distanceM(c, r[i] as LngLat)).toBeCloseTo(distanceM(c, sq[i] as LngLat), 1)
    const east: LngLat = [c[0] + 0.0005, c[1]]
    const [north] = rotateRing([east], c, Math.PI / 2)
    expect(north?.[0]).toBeCloseTo(c[0], 6)
    expect(north?.[1]).toBeGreaterThan(c[1])
  })

  it('angleOf dan rotateRing sejalan: putar sebesar selisih sudut membawa titik ke arah kursor', () => {
    const start: LngLat = [c[0], c[1] + 0.001]
    const now: LngLat = [c[0] + 0.001, c[1]]
    const [p] = rotateRing([start], c, angleOf(c, now) - angleOf(c, start))
    expect(angleOf(c, p as LngLat)).toBeCloseTo(angleOf(c, now), 6)
  })

  it('snapAngle mengunci ke kelipatan 15 derajat; pegangan putar di atas kotak', () => {
    expect((snapAngle((22 * Math.PI) / 180) * 180) / Math.PI).toBeCloseTo(15, 6)
    expect((snapAngle((23 * Math.PI) / 180) * 180) / Math.PI).toBeCloseTo(30, 6)
    const [base, handle] = rotateHandle(sq)
    expect(handle[1]).toBeGreaterThan(base[1])
    expect(base[0]).toBeCloseTo(c[0], 6)
  })
})

describe('titik kembar', () => {
  it('titik kembar berurutan bukan garis saling silang, dan dibuang dari draft', () => {
    const ring: LngLat[] = [
      [116.84, -0.61],
      [116.841, -0.61],
      [116.841, -0.61],
      [116.841, -0.609],
      [116.84, -0.609],
    ]
    expect(selfIntersects({ shape: 'polygon', ring, closed: true })).toBe(false)
    expect(dedupeRing([...ring, [116.84, -0.61]])).toHaveLength(4)
    const d = draftFromFeature({ type: 'Polygon', coordinates: [[...ring, [116.84, -0.61]]] }, undefined)
    expect(d?.shape === 'polygon' ? d.ring.length : 0).toBe(4)
  })

  it('bentuk yang benar-benar silang tetap ketahuan', () => {
    const bow: LngLat[] = [
      [116.84, -0.61],
      [116.841, -0.609],
      [116.841, -0.61],
      [116.84, -0.609],
    ]
    expect(selfIntersects({ shape: 'polygon', ring: bow, closed: true })).toBe(true)
  })
})

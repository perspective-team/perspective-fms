import { LocalProjection, SITE_ORIGIN } from '@fms/domain'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import { describe, expect, it } from 'vitest'
import type { SignProps } from '@/lib/queries'
import { limitToastTitle, routeLimitDrops, signToastFor } from './sign-alerts'

const sign = (p: Partial<SignProps>): SignProps => ({
  id: 'RS-0001',
  sign_type: 'sharp_curve',
  speed_limit_kmh: null,
  label: null,
  direction: 'both',
  bearing: null,
  segment_id: 'E02',
  road: 'HR-01',
  from_node: 'J1',
  to_node: 'J2',
  source: 'editor',
  is_active: true,
  ...p,
})

describe('routeLimitDrops', () => {
  const proj = new LocalProjection(SITE_ORIGIN)
  const at = (x: number, y = 0) => proj.toLonLat(x, y) as [number, number]
  const road = (limit: number, from: number, to: number, extra: Record<string, unknown> = {}): Feature => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [at(from), at(to)] },
    properties: { speed_limit_kmh: limit, is_active: true, has_speed_sign: false, ...extra },
  })
  const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
  const route: LineString = { type: 'LineString', coordinates: [at(0), at(1000)] }

  it('batas turun 40 ke 20 di awal ruas berikutnya; naik lagi tidak diumumkan', () => {
    const r = routeLimitDrops(route, fc([road(40, 0, 400), road(20, 400, 700), road(40, 700, 1000)]), null)
    expect(r).toHaveLength(1)
    expect(r[0]?.limit).toBe(20)
    // titik sampel tiap 10 m: tepat di simpang masih ruas lama
    expect(Math.abs((r[0]?.atM ?? 0) - 400)).toBeLessThanOrEqual(10)
  })
  it('ruas silang di simpang tidak dihitung', () => {
    const cross: Feature = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [at(500, -300), at(500, 300)] },
      properties: { speed_limit_kmh: 10 },
    }
    expect(routeLimitDrops(route, fc([road(40, 0, 1000), cross]), null)).toEqual([])
  })
  it('ruas dengan rambu Site Editor dilewati (sudah ada toast rambu)', () => {
    const roads = fc([road(40, 0, 400), road(20, 400, 1000, { has_speed_sign: true })])
    expect(routeLimitDrops(route, roads, null)).toEqual([])
  })
  it('zona speed menurunkan batas', () => {
    const zone: Feature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [[at(600, -50), at(800, -50), at(800, 50), at(600, 50), at(600, -50)]],
      },
      properties: { type: 'speed_zone', isActive: true, speedLimitKmh: 15 },
    }
    const r = routeLimitDrops(route, fc([road(40, 0, 1000)]), fc([zone]))
    expect(r.map((d) => d.limit)).toEqual([15])
  })
  it('judul toast', () => {
    expect(limitToastTitle(20, 196)).toBe('Batas kecepatan 20 km/jam dalam 200 m')
  })
})

describe('signToastFor', () => {
  it('batas speed: angka batas dan jarak', () => {
    expect(signToastFor(sign({ sign_type: 'speed_limit', speed_limit_kmh: 20 }), 190).title).toBe(
      'Batas 20 km/jam dalam 190 m',
    )
  })
  it('jenis lain: nama jenis', () => {
    expect(signToastFor(sign({}), 190).title).toBe('Rambu 190 m: Tikungan tajam')
  })
  it('teks bebas: isi teksnya', () => {
    expect(signToastFor(sign({ sign_type: 'text', label: 'Awas longsor' }), 190).title).toBe(
      'Rambu 190 m: Awas longsor',
    )
  })
  it('jarak dibulatkan ke 10 m', () => {
    expect(signToastFor(sign({}), 187.4).title).toBe('Rambu 190 m: Tikungan tajam')
    expect(signToastFor(sign({}), 121).title).toBe('Rambu 120 m: Tikungan tajam')
  })
})

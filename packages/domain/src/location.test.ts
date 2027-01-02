import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createLocator, type SiteGeo } from './location'

const dir = fileURLToPath(new URL('../../../data/site/', import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(dir + f, 'utf8'))

const geo: SiteGeo = {
  segments: read('road-network.geojson').features,
  nodes: read('road-nodes.geojson').features,
  geofences: read('geofences.geojson').features,
}
const kmMarkers = read('km-markers.geojson').features as {
  properties: { km: number }
  geometry: { coordinates: [number, number] }
}[]
const meta = read('site-meta.json')
const loc = createLocator(geo)

describe('describeLocation', () => {
  it('panjang HR-01 sesuai site-meta', () => {
    expect(Math.abs(loc.mainRoadLengthM - meta.hr01_length_m) / meta.hr01_length_m).toBeLessThan(0.005)
  })

  it('patok KM di HR-01 terbaca KM yang sama', () => {
    for (const m of kmMarkers) {
      const [lon, lat] = m.geometry.coordinates
      const info = loc.describe(lon, lat)
      if (info.geofenceId) continue // patok di dalam area bernama pakai nama area
      expect(info.roadCode).toBe('HR-01')
      expect(info.km).toBeCloseTo(m.properties.km, 0)
    }
  })

  it('KM 5,0 diberi label HR-01 KM 5,0 (SCN-01)', () => {
    const [lon, lat] = loc.pointAtKm(5)
    const info = loc.describe(lon as number, lat as number)
    expect(info.label).toMatch(/^HR-01 KM 5,0/)
  })

  it('di dalam area muat pakai nama geofence', () => {
    const lp = geo.nodes.find((n) => n.properties.id === 'LP02')
    const [lon, lat] = (lp?.geometry.coordinates ?? [0, 0]) as [number, number]
    expect(loc.describe(lon, lat).label).toBe('Area Front EX-02')
  })

  it('jalan lain: format "<jalan>, <jarak> dari <node>"', () => {
    const e08 = geo.segments.find((s) => s.properties.id === 'E08')
    const coords = e08?.geometry.coordinates ?? []
    const mid = coords[Math.floor(coords.length / 2)] as [number, number]
    const info = loc.describe(mid[0], mid[1])
    expect(info.roadCode).not.toBe('HR-01')
    expect(info.label).toMatch(/^[A-Z0-9-]+, .*dari /)
  })

  it('jauh dari jalan: fallback node terdekat', () => {
    const info = loc.describe(116.8205, -0.6395)
    expect(info.roadCode).toBeNull()
    expect(info.label).toMatch(/dari /)
  })
})

describe('HR-01 setelah ruas dipecah di Site Editor', () => {
  it('ID ruas baru (E-001) tidak mengacak urutan: panjang dan KM tetap', () => {
    type Seg = SiteGeo['segments'][number]
    const e05 = geo.segments.find((s) => s.properties.id === 'E05') as Seg
    const c = e05.geometry.coordinates
    const mid = Math.floor(c.length / 2)
    const a: Seg = {
      ...e05,
      properties: { ...e05.properties, to_node: 'N-001' },
      geometry: { ...e05.geometry, coordinates: c.slice(0, mid + 1) },
    }
    const b: Seg = {
      ...e05,
      properties: { ...e05.properties, id: 'E-001', from_node: 'N-001' },
      geometry: { ...e05.geometry, coordinates: c.slice(mid) },
    }
    const split = createLocator({ ...geo, segments: [...geo.segments.filter((s) => s !== e05), a, b] })
    expect(split.mainRoadLengthM).toBeCloseTo(loc.mainRoadLengthM, 0)
    expect(split.pointAtKm(3)).toEqual(loc.pointAtKm(3))
  })
})

describe('site tanpa jalan hauling (tes GPS dalam kota)', () => {
  const area = {
    type: 'Feature',
    properties: { id: 'GF-1', type: 'facility', name: 'Kantor' },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [106.82, -6.21],
          [106.83, -6.21],
          [106.83, -6.2],
          [106.82, -6.2],
          [106.82, -6.21],
        ],
      ],
    },
  } as SiteGeo['geofences'][number]
  const kota = createLocator({ segments: [], nodes: [], geofences: [area] })

  it('di dalam area: nama area, tanpa jalan', () => {
    expect(kota.describe(106.825, -6.205)).toMatchObject({
      label: 'Kantor',
      geofenceId: 'GF-1',
      roadCode: null,
      distanceToRoadM: null,
    })
  })

  it('di luar area: tidak melempar galat', () => {
    expect(kota.describe(106.7, -6.3)).toMatchObject({
      label: 'Lokasi tidak dikenal',
      km: null,
      segmentId: null,
    })
    expect(kota.mainRoadLengthM).toBe(0)
  })
})

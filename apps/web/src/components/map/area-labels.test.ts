import { booleanPointInPolygon, polygon } from '@turf/turf'
import type { Feature, FeatureCollection } from 'geojson'
import { describe, expect, it } from 'vitest'
import { areaLabelPoints, labelPoint } from './area-labels'

const square = [
  [
    [0, 0],
    [2, 0],
    [2, 2],
    [0, 2],
    [0, 0],
  ],
]
// huruf U terbuka ke atas: pusat massa jatuh di celah tengah (di luar poligon)
const uShape = [
  [
    [0, 0],
    [3, 0],
    [3, 3],
    [2, 3],
    [2, 1],
    [1, 1],
    [1, 3],
    [0, 3],
    [0, 0],
  ],
]

const gf = (props: Record<string, unknown>, coordinates = square): Feature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates },
  properties: { id: 'GF-LZ-01', type: 'loading', isActive: true, ...props },
})
const fc = (...features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })

describe('labelPoint', () => {
  it('uses the center of mass when it is inside', () => {
    const [x, y] = labelPoint(square)
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(1)
  })

  it('stays inside a concave polygon', () => {
    const p = labelPoint(uShape)
    expect(booleanPointInPolygon(p, polygon(uShape), { ignoreBoundary: true })).toBe(true)
  })
})

describe('areaLabelPoints', () => {
  it('returns one named point per active area', () => {
    const out = areaLabelPoints(
      fc(
        gf({ name: ' Front A ' }),
        gf({ id: 'GF-DZ-01', name: 'Disposal', isActive: false }),
        gf({ id: 'GF-FC-01', name: '' }),
      ),
    )
    expect(out.features).toHaveLength(1)
    expect(out.features[0]?.properties).toEqual({ id: 'GF-LZ-01', name: 'Front A', type: 'loading' })
  })

  it('labels the biggest part of a multipolygon', () => {
    const small = [
      [
        [10, 10],
        [10.1, 10],
        [10.1, 10.1],
        [10, 10.1],
        [10, 10],
      ],
    ]
    const out = areaLabelPoints(
      fc({
        type: 'Feature',
        geometry: { type: 'MultiPolygon', coordinates: [small, square] },
        properties: { id: 'GF-FC-02', name: 'Workshop', type: 'facility', isActive: true },
      }),
    )
    const [x, y] = out.features[0]?.geometry.coordinates ?? []
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(1)
  })

  it('handles missing data', () => {
    expect(areaLabelPoints(null).features).toEqual([])
  })
})

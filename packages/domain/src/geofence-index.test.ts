import { describe, expect, it } from 'vitest'
import { LocalProjection } from './geo'
import { GeofenceIndex, type GeofenceInput } from './geofence-index'

const proj = new LocalProjection([117, -0.6])

function square(
  id: string,
  type: GeofenceInput['type'],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  extra = {},
) {
  const ring = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ].map(([x, y]) => proj.toLonLat(x ?? 0, y ?? 0))
  return {
    id,
    name: id,
    type,
    speedLimitKmh: null,
    materialCode: null,
    loaderUnitId: null,
    nodeId: null,
    isActive: true,
    geometry: { type: 'Polygon' as const, coordinates: [ring] },
    ...extra,
  } satisfies GeofenceInput
}

const W = square('GF-LZ-01', 'loading', 0, 0, 100, 100)
const D = square('GF-DS-LZ-01', 'destination', 0, -30, 100, 0, { parentId: 'GF-LZ-01' })

describe('GeofenceIndex kotak destination', () => {
  it('destinationOf: D aktif dengan parent aktif', () => {
    const idx = new GeofenceIndex(proj, [W, D])
    expect(idx.destinationOf('GF-LZ-01')?.id).toBe('GF-DS-LZ-01')
  })

  it('D nonaktif atau parent nonaktif = undefined', () => {
    expect(new GeofenceIndex(proj, [W, { ...D, isActive: false }]).destinationOf('GF-LZ-01')).toBeUndefined()
    expect(new GeofenceIndex(proj, [{ ...W, isActive: false }, D]).destinationOf('GF-LZ-01')).toBeUndefined()
  })

  it('containing titik di D mengembalikan D dengan parentId', () => {
    const idx = new GeofenceIndex(proj, [W, D])
    const hit = idx.containing({ x: 50, y: -15 })
    expect(hit.map((g) => [g.id, g.parentId])).toEqual([['GF-DS-LZ-01', 'GF-LZ-01']])
  })
})

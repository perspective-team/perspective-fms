import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('../../db', () => import('@/server/test-db-mock'))

const { bindTx } = await import('@/server/test-db-mock')
const { trailQuerySchema } = await import('./trail.schema')
const { TRAIL_GRID, trailCell, trailGeoJSON } = await import('./trail.service')
const { trailSegments } = await import('./site.repository')

const ready = await dbReady()

describe('trailQuerySchema', () => {
  it('menerima 1, 8, 24 jam, 3 hari, 7 hari dan fleet opsional', () => {
    expect(trailQuerySchema.parse({ hours: '24' })).toEqual({ hours: 24 })
    expect(trailQuerySchema.parse({ hours: '72' })).toEqual({ hours: 72 })
    expect(trailQuerySchema.parse({ hours: '168' })).toEqual({ hours: 168 })
    expect(trailQuerySchema.parse({ hours: '1', fleetId: 'F1' })).toEqual({ hours: 1, fleetId: 'F1' })
  })

  it('menolak jam lain, jam kosong, dan fleet tidak valid', () => {
    expect(() => trailQuerySchema.parse({ hours: '2' })).toThrow()
    expect(() => trailQuerySchema.parse({ hours: '720' })).toThrow()
    expect(() => trailQuerySchema.parse({})).toThrow()
    expect(() => trailQuerySchema.parse({ hours: '8', fleetId: "F1'; drop" })).toThrow()
  })
})

describe('trailGeoJSON', () => {
  it('sel grid jadi garis 2 titik dengan n', () => {
    expect(TRAIL_GRID).toBe(10_000)
    const fc = trailGeoJSON([
      {
        x1: 1168500,
        y1: -6012,
        x2: 1168501,
        y2: -6011,
        n: 7,
        nu: 2,
        units: ['DT-101', 'DT-102'],
        unitN: [4, 3],
        fleets: ['F1'],
        pts: [116.85, -0.6012, 116.85012, -0.60108],
      },
    ])
    expect(fc.features).toHaveLength(1)
    expect(fc.features[0]?.geometry.coordinates).toEqual([
      [116.85, -0.6012],
      [116.85012, -0.60108],
    ])
    expect(fc.features[0]?.properties).toEqual({
      n: 7,
      nu: 2,
      units: 'DT-101,DT-102',
      unitN: '4,3',
      fleets: 'F1',
    })
  })

  it('jendela panjang pakai sel gabungan', () => {
    expect([1, 8, 24, 72, 168].map((h) => trailCell(h as 1))).toEqual([1, 1, 1, 2, 3])
  })

  it('tanpa baris = koleksi kosong', () => {
    expect(trailGeoJSON([])).toEqual({ type: 'FeatureCollection', features: [] })
  })
})

// Jendela di masa lalu (2020) supaya telemetri live tidak ikut terhitung.
const T0 = new Date('2020-01-01T00:00:00Z')
const at = (s: number) => new Date(T0.getTime() + s * 1000)
const cell = (x: number, y: number): [number, number] => [(1168500 + x) / 1e4, (-6200 + y) / 1e4]
// titik tes ~70 m dari road terdekat: ujung garis = sel / grid, tidak digeser
const offRoad = <T extends { x1: number; y1: number; x2: number; y2: number }>(r: T) => ({
  ...r,
  pts: [r.x1 / 1e4, r.y1 / 1e4, r.x2 / 1e4, r.y2 / 1e4],
})

async function seed(sql: Db) {
  const pts: [string, number, [number, number]][] = [
    // DT-101: (0,0) -> (1,0) -> sel sama -> jeda 55 s ke (5,5) -> (5,6)
    ['DT-101', 0, cell(0, 0)],
    ['DT-101', 5, cell(1, 0)],
    ['DT-101', 10, cell(1, 0)],
    ['DT-101', 65, cell(5, 5)],
    ['DT-101', 70, cell(5, 6)],
    // DT-102 lewat ruas yang sama berlawanan arah
    ['DT-102', 0, cell(1, 0)],
    ['DT-102', 5, cell(0, 0)],
    // dozer (bukan hauler) tidak dihitung
    ['DZ-01', 0, cell(0, 0)],
    ['DZ-01', 5, cell(1, 0)],
  ]
  for (const [unit, s, [lon, lat]] of pts)
    await sql`INSERT INTO telemetry (unit_id, ts, geom, speed_kmh)
      VALUES (${unit}, ${at(s)}, ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 20)`
  // DT-101 di F1 sampai detik 30; DT-102 tidak di F1
  await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, ended_at)
    VALUES ('DT-101', 'F1', ${at(-10)}, ${at(30)})`
}

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withFleetRollback(async (sql) => {
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

describe.skipIf(!ready)('trailSegments (DB)', () => {
  it('ruas per sel, arah dinormalkan, jeda > 30 s dan sel sama dilewati, cuma hauler', async () => {
    const rows = await open(async (sql) => {
      await seed(sql)
      return trailSegments(at(-60), at(120), null)
    })
    expect(rows).toEqual(
      [
        {
          x1: 1168500,
          y1: -6200,
          x2: 1168501,
          y2: -6200,
          n: 2,
          nu: 2,
          units: ['DT-101', 'DT-102'],
          unitN: [1, 1],
          fleets: ['F1'],
        },
        {
          x1: 1168505,
          y1: -6195,
          x2: 1168505,
          y2: -6194,
          n: 1,
          nu: 1,
          units: ['DT-101'],
          unitN: [1],
          fleets: [],
        },
      ].map(offRoad),
    )
  })

  it('saring fleet lewat penugasan yang aktif pada ts', async () => {
    const rows = await open(async (sql) => {
      await seed(sql)
      return trailSegments(at(-60), at(120), 'F1')
    })
    expect(rows).toEqual(
      [
        {
          x1: 1168500,
          y1: -6200,
          x2: 1168501,
          y2: -6200,
          n: 1,
          nu: 1,
          units: ['DT-101'],
          unitN: [1],
          fleets: ['F1'],
        },
      ].map(offRoad),
    )
  })
})

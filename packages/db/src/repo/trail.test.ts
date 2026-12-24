// Tes integrasi rollup jejak (#27): butuh DB lokal yang sudah dimigrasi dan di-seed. Semua di dalam withFleetRollback.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withFleetRollback } from '../test-db'
import { refreshTrailHourly, trailSegments } from './trail'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Jam di masa lalu (2020) supaya telemetri live tidak ikut. H1 = batas jam.
const H1 = Date.parse('2020-01-01T01:00:00Z')
const at = (s: number) => new Date(H1 + s * 1000)
const cell = (x: number, y: number) => [(1168500 + x) / 1e4, (-6200 + y) / 1e4] as const

async function seed(sql: Db) {
  const pts: [string, number, number, number][] = [
    // DT-101 lewat batas jam: (0,0) 00.59.55 -> (1,0) 01.00.05 harus tetap 1 ruas
    ['DT-101', -5, 0, 0],
    ['DT-101', 5, 1, 0],
    ['DT-101', 10, 2, 0],
    // jam berikutnya penuh
    ['DT-101', 3600, 2, 0],
    ['DT-101', 3605, 3, 0],
    ['DT-102', -3000, 1, 0],
    ['DT-102', -2995, 0, 0],
  ]
  for (const [unit, s, x, y] of pts) {
    const [lon, lat] = cell(x, y)
    await sql`INSERT INTO telemetry (unit_id, ts, geom, speed_kmh)
      VALUES (${unit}, ${at(s)}, ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 20)`
  }
  await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, ended_at)
    VALUES ('DT-101', 'F1', ${at(-7200)}, ${at(7200)})`
}

describe.skipIf(skip)('trail_hourly', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('jejak dari rollup + pinggir mentah sama persis dengan hitung mentah', async () => {
    await withFleetRollback(async (sql) => {
      await seed(sql)
      const from = at(-3500)
      const to = at(7300)
      const raw = await trailSegments(sql, from, to, null)
      const rawF1 = await trailSegments(sql, from, to, 'F1')
      // jam 00.00 sampai 02.00 sudah tutup pada 02.10
      const n = await refreshTrailHourly(sql, at(4200))
      expect(n).toBeGreaterThan(0)
      // cuma jam tes (2020): DB lokal bisa sudah berisi rollup worker live
      const hours = await sql<{ h: Date }[]>`
        SELECT DISTINCT hour_start AS h FROM trail_hourly WHERE hour_start < ${at(7200)} ORDER BY 1`
      expect(hours.map((r) => r.h.getTime())).toEqual([H1 - 3_600_000, H1])
      expect(await trailSegments(sql, from, to, null)).toEqual(raw)
      expect(await trailSegments(sql, from, to, 'F1')).toEqual(rawF1)
      expect(raw).toContainEqual(
        expect.objectContaining({
          x1: 1168500,
          y1: -6200,
          x2: 1168501,
          y2: -6200,
          n: 2,
          nu: 2,
          units: ['DT-101', 'DT-102'],
          unitN: [1, 1],
          fleets: ['F1'],
        }),
      )
      expect(rawF1).toContainEqual(
        expect.objectContaining({
          x1: 1168500,
          y1: -6200,
          x2: 1168501,
          y2: -6200,
          n: 1,
          nu: 1,
          units: ['DT-101'],
          unitN: [1],
          fleets: ['F1'],
        }),
      )
      // sel 2x2: ruas di dalam satu sel gabungan hilang, ruas antar sel tetap
      expect(await trailSegments(sql, from, to, null, 2)).toEqual([
        {
          x1: 1168500,
          y1: -6200,
          x2: 1168502,
          y2: -6200,
          n: 1,
          nu: 1,
          units: ['DT-101'],
          unitN: [1],
          fleets: ['F1'],
          // jauh dari road: ujung = sel / grid
          pts: [116.85, -0.62, 116.8502, -0.62],
        },
      ])
      // diulang: tidak menggandakan
      await refreshTrailHourly(sql, at(4200))
      expect(await trailSegments(sql, from, to, null)).toEqual(raw)
    })
    // 170 jam rollup: ~1 s sendirian, bisa > 5 s saat semua tes DB jalan bareng
  }, 20_000)

  it('titik dekat road ditempel dan ikut tikungan road, titik jauh tetap garis lurus', async () => {
    // road berbentuk L di luar site, 0,3 sel dari tengah sel: (0; 0,3) -> (10,3; 0,3) -> (10,3; 10), basis X0/Y0
    const X0 = 1169000
    const Y0 = -7000
    const deg = (x: number, y: number) => [(X0 + x) / 1e4, (Y0 + y) / 1e4] as const
    const rows = await withFleetRollback(async (tx) => {
      const pt = (x: number, y: number) =>
        tx`ST_SetSRID(ST_MakePoint(${deg(x, y)[0]}, ${deg(x, y)[1]}), 4326)`
      await tx`INSERT INTO road_node (id, kind, name, geom) VALUES
        ('TST-A', 'junction', 'Tes A', ${pt(0, 0.3)}), ('TST-B', 'junction', 'Tes B', ${pt(10.3, 10)})`
      await tx`INSERT INTO road_segment (id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh, geom)
        VALUES ('TST-1', 'TST', 'Tes', 'TST-A', 'TST-B', 'haul', 220, 40,
                ST_MakeLine(ARRAY[${pt(0, 0.3)}, ${pt(10.3, 0.3)}, ${pt(10.3, 10)}]))`
      // 3,3 m dari road: (2; 0,6) dan (10,6; 5) di road yang sama, lalu (30; 5) jauh dari road
      for (const [s, x, y] of [
        [0, 2, 0.6],
        [5, 10.6, 5],
        [10, 30, 5],
      ] as const)
        await tx`INSERT INTO telemetry (unit_id, ts, geom, speed_kmh) VALUES ('DT-101', ${at(s)}, ${pt(x, y)}, 20)`
      return trailSegments(tx, at(-1), at(60), null)
    })
    // ujung garis: sel dekat road digeser ke titik terdekat di road, sel jauh tetap tengah sel
    const onRoad = (x: number, y: number) =>
      x <= 10 && y === 0 ? deg(x, 0.3) : x === 10 ? deg(10.3, y) : deg(x, y)
    const seg = (x1: number, y1: number, x2: number, y2: number) => ({
      x1: X0 + x1,
      y1: Y0 + y1,
      x2: X0 + x2,
      y2: Y0 + y2,
      n: 1,
      nu: 1,
      units: ['DT-101'],
      unitN: [1],
      fleets: [],
      pts: [...onRoad(x1, y1), ...onRoad(x2, y2)].map((v) => expect.closeTo(v, 9)),
    })
    expect(rows).toEqual([
      ...Array.from({ length: 8 }, (_, i) => seg(2 + i, 0, 3 + i, 0)),
      ...Array.from({ length: 5 }, (_, i) => seg(10, i, 10, i + 1)),
      seg(10, 5, 30, 5),
    ])
  })
})

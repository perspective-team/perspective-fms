// Tes integrasi rollup jejak (#27): butuh DB lokal yang sudah dimigrasi dan di-seed. Semua di dalam withRollback.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withRollback } from '../test-db'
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
    await withRollback(async (sql) => {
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
      expect(raw).toContainEqual({
        x1: 1168500,
        y1: -6200,
        x2: 1168501,
        y2: -6200,
        n: 2,
        nu: 2,
        units: ['DT-101', 'DT-102'],
        unitN: [1, 1],
        fleets: ['F1'],
      })
      expect(rawF1).toContainEqual({
        x1: 1168500,
        y1: -6200,
        x2: 1168501,
        y2: -6200,
        n: 1,
        nu: 1,
        units: ['DT-101'],
        unitN: [1],
        fleets: ['F1'],
      })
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
        },
      ])
      // diulang: tidak menggandakan
      await refreshTrailHourly(sql, at(4200))
      expect(await trailSegments(sql, from, to, null)).toEqual(raw)
    })
  })
})

// Tab Internal / External: area dumping ditandai di dalam transaksi tes (site bka tidak punya area terklasifikasi).
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { INITIAL_SCHEDULE, productionDayIn } from '@fms/domain'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'ready', hget: vi.fn(async () => null) }) }))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./reports.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const day = productionDayIn(INITIAL_SCHEDULE, DAY)
const period = { preset: 'custom' as const, from: day.start, to: day.end, label: DAY }
/** jam ke-h sejak 06.00; shift malam mulai jam ke-12 */
const h = (n: number) => new Date(day.start.getTime() + n * 3_600_000)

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

/** Dua fleet dengan area dumping berbeda: `INT` jadi internal, `EXT` jadi external. */
async function scene(sql: Db, tag = true) {
  await sql`UPDATE geofence SET props = props - 'haul_type'`
  const fleets = await sql<{ id: string; dump: string }[]>`
    SELECT DISTINCT ON (dump_geofence_id) id, dump_geofence_id AS dump FROM fleet
    WHERE dump_geofence_id IS NOT NULL ORDER BY dump_geofence_id, id LIMIT 2`
  const [int, ext] = fleets
  if (!int || !ext) throw new Error('seed butuh dua fleet dengan area dumping berbeda')
  if (tag) {
    await sql`UPDATE geofence SET props = props || '{"haul_type": "internal"}' WHERE id = ${int.dump}`
    await sql`UPDATE geofence SET props = props || '{"haul_type": "external"}' WHERE id = ${ext.dump}`
  }
  const trip = (
    unit: string,
    dump: string | null,
    hour: number,
    payload: number,
    fleet: string | null = null,
  ) => sql`
    INSERT INTO cycle (unit_id, fleet_id, dump_geofence_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
    VALUES (${unit}, ${fleet}, ${dump}, 'OB', ${DAY}, ${hour < 12 ? 'DS' : 'NS'}, ${h(hour)}, ${h(hour)}, ${payload}, 'valid')`
  const state = (unit: string, status: string, from: number, to: number, reason: string | null = null) => sql`
    INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, shift_date, shift_code)
    VALUES (${unit}, ${status}, ${reason}, ${h(from)}, ${h(to)}, ${DAY}, ${from < 12 ? 'DS' : 'NS'})`
  const fuel = (unit: string, hour: number, liter: number) => sql`
    INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l) VALUES (${unit}, ${h(hour)}, ${liter})`
  const assign = (unit: string, fleet: string) => sql`
    INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, ended_at, reason)
    VALUES (${unit}, ${fleet}, ${h(-48)}, ${h(48)}, 'tes')`

  // DT-101: siang 2 internal + 1 external = shift internal, malam 1 external = shift external
  await trip('DT-101', int.dump, 1, 30, int.id)
  await trip('DT-101', int.dump, 2, 30, int.id)
  await trip('DT-101', ext.dump, 3, 40, ext.id)
  await trip('DT-101', ext.dump, 13, 40, ext.id)
  await state('DT-101', 'operating', 0, 2)
  await state('DT-101', 'standby', 2, 4, 'S01')
  // satu interval lewat ganti shift: 1 jam ikut siang, 3 jam ikut malam
  await state('DT-101', 'operating', 11, 15)
  await fuel('DT-101', 1, 60)
  await fuel('DT-101', 13, 25)
  // DT-102: rusak seharian tanpa ritase, ikut tujuan fleet-nya
  await assign('DT-102', int.id)
  await state('DT-102', 'breakdown', 0, 24)
  await sql`
    INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at)
    VALUES ('DT-102', 'B01', 'backfill', 'resolved', ${h(0)}, ${h(24)})`
  // DT-103: area dumping tidak tercatat dan tanpa fleet
  await trip('DT-103', null, 5, 20)
  await state('DT-103', 'operating', 4, 6)
  await fuel('DT-103', 5, 10)
  // hujan 1 jam di tengah standby DT-101
  await sql`INSERT INTO weather_log (started_at, ended_at, condition) VALUES (${h(3)}, ${h(4)}, 'hujan_lebat')`
}

const ob = (o: Awaited<ReturnType<typeof service.overview>>) =>
  o.production.find((p) => p.materialCode === 'OB')

describe.skipIf(skip)('Ringkasan per jenis hauling', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('ritase ikut area dumping, sisanya dihitung belum terklasifikasi, jumlahnya sama dengan Semua', async () => {
    const r = await open(async (sql) => {
      await scene(sql)
      await sql`INSERT INTO shift_target (shift_date, shift_code, material_code, target) VALUES (${DAY}, 'DS', 'OB', 900)`
      return {
        types: await service.haulTypes(),
        all: await service.overview(period),
        int: await service.overview(period, 'internal'),
        ext: await service.overview(period, 'external'),
      }
    })
    expect(r.types).toEqual(['internal', 'external'])
    expect(ob(r.all)).toMatchObject({ actual: 160, ritase: 5, target: 900 })
    // target shift berlaku untuk seluruh site, jadi tidak dipakai di tab
    expect(ob(r.int)).toMatchObject({ actual: 60, ritase: 2, target: 0, targetPerHour: null })
    expect(ob(r.ext)).toMatchObject({ actual: 80, ritase: 2 })
    expect([r.all.unclassified, r.int.unclassified, r.ext.unclassified]).toEqual([1, 1, 1])
    expect(r.int.hourly.map((x) => x.slot).sort()).toEqual([1, 2])
    expect(r.int.chart.slots).toHaveLength(24)
    expect(r.ext.fleetHourly.reduce((a, x) => a + x.ritase, 0)).toBe(2)
    expect(r.int.fleets.map((f) => f.ritase)).toEqual([2])
  })

  it('plan bulanan jadi target tab untuk material ton, tidak untuk Semua atau jenis tanpa plan', async () => {
    const r = await open(async (sql) => {
      await scene(sql)
      const [mat] = await sql<
        { code: string }[]
      >`SELECT code FROM material WHERE unit = 'TON' ORDER BY sort LIMIT 1`
      const [dump] = await sql<
        { id: string }[]
      >`SELECT id FROM geofence WHERE props->>'haul_type' = 'internal'`
      if (!mat || !dump) throw new Error('seed butuh material ton dan area internal')
      await sql`
        INSERT INTO cycle (unit_id, dump_geofence_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
        VALUES ('DT-101', ${dump.id}, ${mat.code}, ${DAY}, 'DS', ${h(4)}, ${h(4)}, 50, 'valid')`
      await sql`INSERT INTO haul_plan (month, haul_type, plan_ton, updated_by) VALUES ('2020-03-01', 'internal', 31000, 'tes')`
      return {
        code: mat.code,
        int: await service.overview(period, 'internal'),
        ext: await service.overview(period, 'external'),
        all: await service.overview(period),
      }
    })
    const ton = (o: typeof r.int) => o.production.find((p) => p.materialCode === r.code)
    expect(ton(r.int)?.actual).toBe(50)
    expect(ton(r.int)?.target).toBeCloseTo(1000, 6)
    expect(ton(r.int)?.targetPerHour).toBeCloseTo(1000 / 24, 6)
    expect(ob(r.int)?.target).toBe(0)
    expect(r.ext.production.every((p) => p.target === 0)).toBe(true)
    expect(ton(r.all)?.target).toBe(0)
  })

  it('PA, UA, EWH, pareto, dan fuel per shift truk: ritase terbanyak, tanpa ritase ikut fleet', async () => {
    const r = await open(async (sql) => {
      await scene(sql)
      return {
        all: await service.overview(period),
        int: await service.overview(period, 'internal'),
        ext: await service.overview(period, 'external'),
      }
    })
    const H = 3600
    // internal: DT-101 siang (operasi 2 + 1, standby 2) dan DT-102 rusak 24 jam
    expect(r.int.timeModel.EWH).toBe(3 * H)
    expect(r.int.timeModel.PA).toBeCloseTo(5 / 29)
    // 1 dari 2 jam standby jatuh di jam hujan
    expect(r.int.timeModel.UA).toBeCloseTo(3 / 4)
    expect(r.int.unitModels.map((u) => u.unitId).sort()).toEqual(['DT-101', 'DT-102'])
    expect(r.int.constraints.find((c) => c.key === 'bd:B01')?.hours).toBeCloseTo(24)
    expect(r.int.constraints.find((c) => c.key === 'dc:S01')?.hours).toBeCloseTo(2)
    expect(r.int.fuel).toEqual({ totalL: 60, units: [{ unitId: 'DT-101', cls: 'dump_truck', usedL: 60 }] })
    expect(r.int.fuelRatio.OB).toBeCloseTo(1)
    // external: DT-101 malam saja
    expect(r.ext.timeModel.EWH).toBe(3 * H)
    expect(r.ext.timeModel.PA).toBe(1)
    expect(r.ext.constraints).toEqual([])
    expect(r.ext.fuel.totalL).toBe(25)
    // DT-103 tanpa ritase terklasifikasi dan tanpa fleet: cuma di Semua
    expect(r.all.timeModel.EWH).toBe(8 * H)
    expect(r.all.fuel.totalL).toBe(95)
  })

  it('truk rusak yang diganti tetap ikut fleet terakhirnya, yang dilepas biasa tidak', async () => {
    const r = await open(async (sql) => {
      await scene(sql)
      // dikeluarkan sejam sesudah rusak, tanpa fleet sampai lewat hari ini
      await sql`UPDATE fleet_assignment SET ended_at = ${h(1)} WHERE unit_id = 'DT-102' AND reason = 'tes'`
      await sql`
        INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, ended_at, reason, breakdown_id)
        SELECT 'DT-102', NULL, ${h(1)}, ${h(48)}, 'tes', id FROM breakdown
        WHERE unit_id = 'DT-102' AND reported_at = ${h(0)}`
      const replaced = await service.overview(period, 'internal')
      await sql`UPDATE fleet_assignment SET breakdown_id = NULL WHERE unit_id = 'DT-102' AND reason = 'tes'`
      return { replaced, detached: await service.overview(period, 'internal') }
    })
    const hours = (o: typeof r.replaced) => o.constraints.find((c) => c.key === 'bd:B01')?.hours
    expect(hours(r.replaced)).toBeCloseTo(24)
    // dilepas tanpa breakdown: shift siang masih punya fleet, shift malam cuma di Semua
    expect(hours(r.detached)).toBeCloseTo(12)
  })

  it('belum ada ritase: plan tetap tampil dengan aktual 0; ritase tanpa BBM jenisnya: tanpa rasio', async () => {
    const r = await open(async (sql) => {
      await scene(sql)
      await sql`DELETE FROM fuel_hourly WHERE unit_id = 'DT-101' AND hour_start = ${h(1)}`
      const noFuel = await service.overview(period, 'internal')
      await sql`DELETE FROM cycle WHERE dump_end_at >= ${h(0)} AND dump_end_at < ${h(24)}`
      const [mat] = await sql<
        { code: string }[]
      >`SELECT code FROM material WHERE unit = 'TON' ORDER BY sort LIMIT 1`
      await sql`UPDATE geofence SET material_code = ${mat?.code ?? null} WHERE props->>'haul_type' = 'external'`
      await sql`INSERT INTO haul_plan (month, haul_type, plan_ton, updated_by) VALUES ('2020-03-01', 'external', 31000, 'tes')`
      return { code: mat?.code, noFuel, ext: await service.overview(period, 'external') }
    })
    expect(r.noFuel.fuelRatio.OB).toBeNull()
    expect(r.ext.production).toMatchObject([{ materialCode: r.code, actual: 0, ritase: 0 }])
    expect(r.ext.production[0]?.target).toBeCloseTo(1000, 6)
  })

  it('site tanpa area terklasifikasi: tanpa tab, tidak ada hitungan belum terklasifikasi', async () => {
    const r = await open(async (sql) => {
      await scene(sql, false)
      return { types: await service.haulTypes(), all: await service.overview(period) }
    })
    expect(r.types).toEqual([])
    expect(r.all.unclassified).toBe(0)
    expect(ob(r.all)?.ritase).toBe(5)
  })
})

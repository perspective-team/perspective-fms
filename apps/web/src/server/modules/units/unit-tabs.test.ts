// Tes endpoint tab Kinerja dan Fuel per unit. DB lokal lewat withRollback, data di tahun 2020 supaya tidak
// bercampur data simulator.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { UnitRange } from './unit-period'

vi.mock('server-only', () => ({}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { unitFuel, unitPerformance } = await import('./unit-tabs.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const R: UnitRange = {
  key: '7d',
  from: new Date('2020-03-01T00:00:00Z'),
  to: new Date('2020-03-02T00:00:00Z'),
  label: 'x',
}
const at = (iso: string) => new Date(iso)

async function seed(sql: Db) {
  const log = (status: string, from: string, to: string) => sql`
    INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
    VALUES ('DT-101', ${status}, ${at(from)}, ${at(to)}, '2020-03-01', 'DS')`
  await log('operating', '2020-03-01T01:00:00Z', '2020-03-01T05:00:00Z')
  await log('delay', '2020-03-01T05:00:00Z', '2020-03-01T06:00:00Z')
  await log('standby', '2020-03-01T06:00:00Z', '2020-03-01T08:00:00Z')
  await log('breakdown', '2020-03-01T08:00:00Z', '2020-03-01T09:00:00Z')
  const [m] = await sql<{ code: string }[]>`SELECT code FROM material WHERE unit = 'BCM' LIMIT 1`
  const mat = m?.code
  const cyc = (
    dumpEnd: string,
    p: [number, number, number, number | null, number, number, number],
    payload: number,
    status = 'valid',
  ) => sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload,
                       queue_load_s, load_s, haul_s, queue_dump_s, dump_s, return_s, total_s, status)
    VALUES ('DT-101', 'EX-01', ${mat ?? ''}, '2020-03-01', 'DS', ${at(dumpEnd)}, ${at(dumpEnd)}, ${payload},
            ${p[0]}, ${p[1]}, ${p[2]}, ${p[3]}, ${p[4]}, ${p[5]}, ${p[6]}, ${status})`
  await cyc('2020-03-01T02:00:00Z', [60, 120, 600, 30, 60, 500, 1370], 20)
  await cyc('2020-03-01T03:00:00Z', [120, 180, 700, null, 80, 540, 1620], 30)
  await cyc('2020-03-01T04:00:00Z', [10, 10, 10, 10, 10, 10, 60], 99, 'suspect')
  const fh = (hour: string, used: number, idle: number) => sql`
    INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l, engine_s, idle_fuel_l)
    VALUES ('DT-101', ${at(hour)}, ${used}, 3600, ${idle})`
  await fh('2020-03-01T01:00:00Z', 40, 5)
  await fh('2020-03-01T02:00:00Z', 50, 3)
  await sql`INSERT INTO refuel_event (unit_id, ts, liters, source, hm) VALUES ('DT-101', ${at('2020-03-01T03:00:00Z')}, 300, 'FS', 1240.5)`
  await sql`INSERT INTO refuel_event (unit_id, ts, liters, source) VALUES ('DT-102', ${at('2020-03-01T03:00:00Z')}, 200, 'FS')`
}

describe.skipIf(skip)('tab Kinerja dan Fuel unit (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('kinerja truk', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      const p = await unitPerformance('DT-101', R)
      expect(p).toMatchObject({
        asLoader: false,
        ritase: 2,
        volume: 50,
        materialUnit: 'BCM',
        avgCycleS: 1495,
        ritPerHour: 0.4,
        phases: { queueLoadS: 90, loadS: 150, haulS: 650, queueDumpS: 30, dumpS: 70, returnS: 520 },
        hours: { operating: 14400, delay: 3600, standby: 7200, breakdown: 3600 },
        daily: [{ date: '2020-03-01', ritase: 2, volume: 50 }],
      })
      expect(p.model.PA).toBe(0.875)
      expect(p.model.EU).toBe(0.625)
      expect(p.model.MA).toBeCloseTo(0.8333, 4)
      expect(p.model.UA).toBeCloseTo(0.7143, 4)
    })
  })

  it('kinerja excavator = volume dimuat', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      const p = await unitPerformance('EX-01', R)
      expect(p).toMatchObject({ asLoader: true, ritase: null, volume: 50, phases: null })
    })
  })

  it('periode harian tanpa grafik per hari', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      expect((await unitPerformance('DT-101', { ...R, key: 'today' })).daily).toEqual([])
    })
  })

  it('unit tanpa data', async () => {
    await withRollback(async (sql) => {
      current = sql
      const p = await unitPerformance('LV-01', R)
      expect(p).toMatchObject({ ritase: 0, volume: 0, ritPerHour: null, avgCycleS: null })
      expect(p.model.PA).toBeNull()
      expect(await unitFuel('LV-01', R)).toMatchObject({
        usedL: 0,
        rateLph: null,
        lPerUnit: null,
        refuels: [],
      })
    })
  })

  it('fuel', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      const f = await unitFuel('DT-101', R)
      expect(f).toMatchObject({
        usedL: 90,
        rateLph: 45,
        lPerUnit: 1.8,
        idleFuelL: 8,
        bucket: 'day',
        series: [{ at: '2020-03-01', usedL: 90 }],
      })
      expect(f.refuels).toHaveLength(1)
      expect(f.refuels[0]).toMatchObject({ hm: 1240.5, liters: 300 })
      const h = await unitFuel('DT-101', { ...R, key: 'today' })
      expect(h.bucket).toBe('hour')
      expect(h.series).toHaveLength(2)
    })
  })

  it('unit tidak ada', async () => {
    await withRollback(async (sql) => {
      current = sql
      await expect(unitPerformance('DT-999', R)).rejects.toMatchObject({ status: 404 })
    })
  })
})

// Tes endpoint tab Kinerja, Fuel, Keselamatan, dan Perawatan per unit. DB lokal lewat withRollback, data di tahun 2020 supaya tidak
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

const { unitFuel, unitMaintenance, unitPerformance, unitSafety } = await import('./unit-tabs.service')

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
  // data demo tanpa excavator (fleet dikunci front): alat muat untuk tes "kinerja excavator" dibuat di sini
  await sql`INSERT INTO unit (id, model_id, class, role) VALUES ('EX-T1', 'PC850-8', 'excavator', 'loader')`
  const cyc = (
    dumpEnd: string,
    p: [number, number, number, number | null, number, number, number],
    payload: number,
    status = 'valid',
  ) => sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload,
                       queue_load_s, load_s, haul_s, queue_dump_s, dump_s, return_s, total_s, status)
    VALUES ('DT-101', 'EX-T1', ${mat ?? ''}, '2020-03-01', 'DS', ${at(dumpEnd)}, ${at(dumpEnd)}, ${payload},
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
      const p = await unitPerformance('EX-T1', R)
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

  async function seedSafety(sql: Db) {
    await seed(sql)
    const geom = sql`ST_SetSRID(ST_MakePoint(117.5, 0.5), 4326)`
    for (const u of ['DT-101', 'DT-102']) {
      await sql`INSERT INTO overspeed_event (unit_id, operator_id, started_at, max_speed_kmh, speed_limit_kmh, severity, geom)
        VALUES (${u}, 'OPR-1001', ${at('2020-03-01T02:00:00Z')}, 45, 40, 'minor', ${geom})`
    }
    await sql`INSERT INTO alert (type, severity, unit_id, title, created_at, payload)
      VALUES ('fatigue', 'warning', 'DT-101', 'x', ${at('2020-03-01T03:00:00Z')}, '{"operatorId":"OPR-1001"}')`
    const [a] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, p2h)
      VALUES ('DT-101', 'OPR-1001', '2020-03-01', 'DS', ${at('2020-03-01T00:30:00Z')}, ${at('2020-03-01T10:00:00Z')},
              '{"failed":["lampu"]}') RETURNING id`
    await sql`INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at)
      VALUES ('DT-101', 'OPR-1001', '2020-03-01', 'DS', ${at('2020-03-01T10:00:00Z')})`
    await sql`INSERT INTO fit_check (session_id, operator_id, unit_id, slept_6h, on_medication, has_problem, ready, risks, submitted_at)
      VALUES (${a?.id ?? 0}, 'OPR-1001', 'DT-101', false, false, false, true, '{slept_6h}', ${at('2020-03-01T00:40:00Z')})`
    const [c] = await sql<{ code: string }[]>`SELECT code FROM breakdown_category LIMIT 1`
    // satu breakdown terbuka per unit (index breakdown_one_open): breakdown terbuka DT-101 dari seed ditutup dulu
    await sql`UPDATE breakdown SET status = 'resolved', resolved_at = reported_at WHERE unit_id = 'DT-101' AND status <> 'resolved'`
    const bd = (reported: string, resolved: string | null) => sql`
      INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at, hm_at_report, hm_at_resolve, engine_seconds)
      VALUES ('DT-101', ${c?.code ?? ''}, 'dispatcher', ${resolved ? 'resolved' : 'reported'}, ${at(reported)}, ${resolved ? at(resolved) : null},
              ${resolved ? 1234.5 : null}, ${resolved ? 1236.0 : null}, ${resolved ? 900 : null})`
    await bd('2020-03-01T08:00:00Z', '2020-03-01T09:30:00Z')
    await bd('2020-02-29T20:00:00Z', null)
  }

  it('keselamatan cuma unit ini', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seedSafety(sql)
      const s = await unitSafety('DT-101', R)
      expect(s.overspeeds).toHaveLength(1)
      expect(s.overspeeds[0]).toMatchObject({ maxSpeedKmh: 45, speedLimitKmh: 40, severity: 'minor' })
      expect(s.fatigue).toHaveLength(1)
      expect(s.sessions).toHaveLength(2)
      // sesi lama tanpa template: label = label checklist lama, atau kuncinya kalau tidak ada
      expect(s.sessions[1]).toMatchObject({
        p2h: 'fail',
        p2hFailed: [{ key: 'lampu', label: 'lampu', code: null }],
        p2hWarnings: [],
        fitRisks: ['slept_6h'],
      })
      expect(s.sessions[0]).toMatchObject({ p2h: 'none', p2hFailed: [], fitRisks: null, logoutAt: null })
    })
  })

  it('perawatan: HMBD dan MTBF/MTTR', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seedSafety(sql)
      const m = await unitMaintenance('DT-101', R)
      expect(m.breakdowns).toHaveLength(2)
      expect(m.breakdowns[0]).toMatchObject({ hmAtReport: 1234.5, engineSeconds: 900, seconds: 5400 })
      expect(m.reliability).toEqual({ count: 1, mtbfH: 5, mttrH: 1.5 })
    })
  })

  it('perawatan tanpa breakdown', async () => {
    await withRollback(async (sql) => {
      current = sql
      const m = await unitMaintenance('LV-01', R)
      expect(m.reliability).toEqual({ count: 0, mtbfH: null, mttrH: null })
      expect(m.breakdowns).toEqual([])
    })
  })

  it('unit tidak ada', async () => {
    await withRollback(async (sql) => {
      current = sql
      await expect(unitPerformance('DT-999', R)).rejects.toMatchObject({ status: 404 })
    })
  })
})

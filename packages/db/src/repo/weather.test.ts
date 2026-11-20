// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua di dalam withRollback.
import { beforeAll, describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { rainTime } from './weather'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

describe.skipIf(skip)('rainTime: jam hujan + standby di jam hujan', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('standby dipotong di potongan hujan, operasi dan cerah tidak dihitung', async () => {
    const r = await withRollback(async (sql) => {
      await sql`DELETE FROM unit_state_daily`
      await sql`DELETE FROM unit_state_log`
      await sql`DELETE FROM weather_log`
      await sql`
        INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code) VALUES
          ('DT-101', 'standby', '2026-11-08T02:00:00Z', '2026-11-08T04:00:00Z', '2026-11-08', 'DS'),
          ('DT-101', 'operating', '2026-11-08T04:00:00Z', NULL, '2026-11-08', 'DS'),
          ('DT-102', 'standby', '2026-11-08T03:30:00Z', NULL, '2026-11-08', 'DS')`
      await sql`
        INSERT INTO weather_log (started_at, ended_at, condition) VALUES
          ('2026-11-08T01:00:00Z', '2026-11-08T03:00:00Z', 'cerah'),
          ('2026-11-08T03:00:00Z', '2026-11-08T04:30:00Z', 'hujan_lebat'),
          ('2026-11-08T04:30:00Z', NULL, 'cerah')`
      const from = new Date('2026-11-08T02:00:00Z')
      const to = new Date('2026-11-08T05:00:00Z')
      return {
        all: await rainTime(sql, from, to),
        one: await rainTime(sql, from, to, 'DT-101'),
        dry: await rainTime(sql, from, new Date('2026-11-08T03:00:00Z')),
      }
    })
    expect(r.all.rainS).toBe(5400)
    const byUnit = Object.fromEntries(r.all.standby.map((s) => [s.unitId, s.seconds]))
    // DT-101 standby 03:00 sampai 04:00 di jam hujan, DT-102 03:30 sampai 04:30
    expect(byUnit).toEqual({ 'DT-101': 3600, 'DT-102': 3600 })
    expect(r.one.standby).toEqual([{ unitId: 'DT-101', cls: 'dump_truck', seconds: 3600 }])
    expect(r.dry).toEqual({ rainS: 0, standby: [] })
  })
})

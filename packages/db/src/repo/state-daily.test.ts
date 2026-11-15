// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make migrate && make seed`).
// Semua di dalam withRollback; tabel ringkasan dan log dikosongkan di transaksi tes saja.
import { INITIAL_SCHEDULE, planShiftChange, type ShiftSchedule } from '@fms/domain'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { asRootDb, dbReady, withRollback } from '../test-db'
import { refreshStateDaily, stateSeconds } from './state-daily'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Fixture sama dengan packages/domain/src/shift-fixtures.ts (tidak diekspor paket).
const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const planA = planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, { ishomaWindowMin: 120 })
if (!planA.ok) throw new Error(planA.code)
const SA: ShiftSchedule = [...INITIAL_SCHEDULE, planA.version]

const NOW = new Date('2026-11-09T04:00:00Z')

/** Satu interval DT-101 operating Sab 7 Nov 05.00 sampai Sen 9 Nov 08.00 WITA. */
async function setup(sql: Db): Promise<void> {
  await sql`DELETE FROM unit_state_daily`
  await sql`DELETE FROM unit_state_log`
  await sql`
    INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
    VALUES ('DT-101', 'operating', '2026-11-06T21:00:00Z', '2026-11-09T00:00:00Z', '2026-11-06', 'NS')`
}

async function dailyRows(sql: Db) {
  const rows = await sql<{ dayStart: Date; seconds: number }[]>`
    SELECT day_start, seconds FROM unit_state_daily WHERE unit_id = 'DT-101' ORDER BY day_start`
  return rows.map((r) => [r.dayStart.toISOString(), r.seconds])
}

async function sumSeconds(sql: Db, from: string, to: string, schedule: ShiftSchedule): Promise<number> {
  const src = (await stateSeconds(sql, new Date(from), new Date(to), schedule)).query
  const [r] = await sql<
    { s: number }[]
  >`SELECT sum(seconds)::float8 AS s FROM (${src}) x WHERE unit_id = 'DT-101'`
  return r?.s ?? 0
}

describe.skipIf(skip)('unit_state_daily per hari produksi dari jadwal', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('hari transisi 25 jam: batas lama sebelum, batas baru sesudah', async () => {
    const r = await withRollback(async (sql) => {
      await setup(sql)
      const days = await refreshStateDaily(asRootDb(sql), NOW, SA)
      const again = await refreshStateDaily(asRootDb(sql), NOW, SA)
      return { days, again, rows: await dailyRows(sql) }
    })
    expect(r.days).toBe(3)
    // 2 hari tutup terakhir selalu dihitung ulang
    expect(r.again).toBe(2)
    expect(r.rows).toEqual([
      ['2026-11-05T22:00:00.000Z', 3600],
      ['2026-11-06T22:00:00.000Z', 90000],
      ['2026-11-07T23:00:00.000Z', 86400],
    ])
  })

  it('stateSeconds memakai ringkasan + interval mentah', async () => {
    const r = await withRollback(async (sql) => {
      await setup(sql)
      await refreshStateDaily(asRootDb(sql), NOW, SA)
      return {
        twoDays: await sumSeconds(sql, '2026-11-06T22:00:00Z', '2026-11-08T23:00:00Z', SA),
        partial: await sumSeconds(sql, '2026-11-07T23:00:00Z', '2026-11-09T02:00:00Z', SA),
        rawOnly: await sumSeconds(sql, '2026-11-08T23:00:00Z', '2026-11-09T02:00:00Z', SA),
      }
    })
    expect(r.twoDays).toBe(176400)
    expect(r.partial).toBe(90000)
    expect(r.rawOnly).toBe(3600)
  })

  it('interval mentah (dipecah per index, #28) sama persis dengan rumus lama di data seed', async () => {
    const r = await withRollback(async (sql) => {
      // sepotong data seed: interval tertutup, yang melewati batas, dan yang masih terbuka
      const [b] = await sql<{ hi: Date }[]>`SELECT max(started_at) AS hi FROM unit_state_log`
      if (!b?.hi) return null
      const hi = new Date(b.hi.getTime() - 3_600_000)
      const lo = new Date(hi.getTime() - 6 * 3_600_000)
      const src = (await stateSeconds(sql, lo, hi, INITIAL_SCHEDULE)).query
      const [n] = await sql<{ s: number; c: number }[]>`
        SELECT round(sum(seconds)::numeric, 3)::float8 AS s, count(*)::int AS c FROM (${src}) x`
      const [o] = await sql<{ s: number; c: number }[]>`
        SELECT round(sum(EXTRACT(EPOCH FROM (LEAST(coalesce(ended_at, ${hi}), ${hi}) - GREATEST(started_at, ${lo}))))::numeric, 3)::float8 AS s,
               count(*)::int AS c
        FROM unit_state_log WHERE started_at < ${hi} AND (ended_at IS NULL OR ended_at > ${lo})`
      return { n, o }
    })
    if (!r) return
    expect(r.n).toEqual(r.o)
  })

  it('jadwal awal tetap 24 jam', async () => {
    const r = await withRollback(async (sql) => {
      await setup(sql)
      const days = await refreshStateDaily(asRootDb(sql), NOW, INITIAL_SCHEDULE)
      return { days, rows: await dailyRows(sql) }
    })
    expect(r.days).toBe(3)
    expect(r.rows).toEqual([
      ['2026-11-05T22:00:00.000Z', 3600],
      ['2026-11-06T22:00:00.000Z', 86400],
      ['2026-11-07T22:00:00.000Z', 86400],
    ])
  })

  it('data telat di hari yang sudah diringkas ikut masuk saat refresh berikutnya', async () => {
    const r = await withRollback(async (sql) => {
      await setup(sql)
      await refreshStateDaily(asRootDb(sql), NOW, INITIAL_SCHEDULE)
      // interval DT-102 baru masuk (backlog worker) untuk hari 7 Nov 22:00Z yang sudah diringkas
      await sql`
        INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
        VALUES ('DT-102', 'standby', '2026-11-08T10:00:00Z', '2026-11-08T11:00:00Z', '2026-11-08', 'DS')`
      await refreshStateDaily(asRootDb(sql), NOW, INITIAL_SCHEDULE)
      const [late] = await sql<{ s: number }[]>`
        SELECT sum(seconds)::float8 AS s FROM unit_state_daily WHERE unit_id = 'DT-102'`
      return { late: late?.s, rows: await dailyRows(sql) }
    })
    expect(r.late).toBe(3600)
    expect(r.rows).toHaveLength(3)
  })
})

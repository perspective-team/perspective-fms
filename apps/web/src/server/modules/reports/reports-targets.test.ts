// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make migrate && make seed`).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { INITIAL_SCHEDULE, planShiftChange, type ShiftSchedule } from '@fms/domain'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const holder: { sql: Db | null } = { sql: null }
vi.mock('@/server/db', () => ({ db: () => holder.sql }))
vi.mock('../../db', () => ({ db: () => holder.sql }))

const repo = await import('./reports.repository')
const { targetShifts } = await import('./reports.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Fixture sama dengan packages/domain/src/shift-fixtures.ts (tidak diekspor paket).
const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const planA = planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, { ishomaWindowMin: 120 })
if (!planA.ok) throw new Error(planA.code)
const SA: ShiftSchedule = [...INITIAL_SCHEDULE, planA.version]

async function obTarget(sql: Db, from: string, to: string, schedule: ShiftSchedule): Promise<number | null> {
  holder.sql = sql
  const rows = await repo.shiftTargets(targetShifts({ from: new Date(from), to: new Date(to) }, schedule))
  const ob = rows.filter((r) => r.materialCode === 'OB')
  return ob.length > 0 ? ob.reduce((a, r) => a + r.target, 0) : null
}

describe.skipIf(skip)('target laporan per shift dari jadwal', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('hari sesudah transisi ikut DS jam baru, hari transisi ikut jam lama', async () => {
    const r = await withRollback(async (sql) => {
      await sql`DELETE FROM shift_target WHERE shift_date BETWEEN '2026-11-06' AND '2026-11-09'`
      await sql`
        INSERT INTO shift_target (shift_date, shift_code, material_code, target) VALUES
          ('2026-11-07', 'DS', 'OB', 100), ('2026-11-07', 'NS', 'OB', 200),
          ('2026-11-08', 'DS', 'OB', 300), ('2026-11-08', 'NS', 'OB', 400)`
      return {
        day8: await obTarget(sql, '2026-11-07T23:00:00Z', '2026-11-08T23:00:00Z', SA),
        day7: await obTarget(sql, '2026-11-06T22:00:00Z', '2026-11-07T23:00:00Z', SA),
        initial7: await obTarget(sql, '2026-11-06T22:00:00Z', '2026-11-07T22:00:00Z', INITIAL_SCHEDULE),
      }
    })
    // SQL lama (jam 06.00 / 18.00 tetap) kehilangan DS 8 Nov yang mulai 07.00
    expect(r.day8).toBe(700)
    expect(r.day7).toBe(300)
    expect(r.initial7).toBe(300)
  })

  it('daftar shift kosong', async () => {
    expect(await repo.shiftTargets([])).toEqual([])
  })

  it('targetShifts cuma shift yang mulai di dalam rentang', () => {
    const list = targetShifts(
      { from: new Date('2026-11-07T12:00:00Z'), to: new Date('2026-11-08T12:00:00Z') },
      SA,
    )
    // NS 7 Nov (transisi) mulai 10.00Z, sebelum rentang: tidak ikut
    expect(list).toEqual([
      { shiftDate: '2026-11-08', shiftCode: 'DS' },
      { shiftDate: '2026-11-08', shiftCode: 'NS' },
    ])
  })
})

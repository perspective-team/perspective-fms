// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make migrate && make seed`).
// Semua di dalam withRollback, jadi baris tes tidak tertinggal.
import { INITIAL_SCHEDULE, planShiftChange, SCHEDULE_ORIGIN, type ShiftScheduleVersion } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { ALL_TABLES } from '../seed/master'
import { dbReady, withRollback } from '../test-db'
import { insertInitialShiftSchedule, loadShiftSchedule } from './shift-schedule'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Fixture sama dengan packages/domain/src/shift-fixtures.ts (tidak diekspor paket).
const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const INPUT_B = { dsStart: '05:00', nsStart: '17:00', dsIshomaStart: '10:30', nsIshomaStart: '22:30' }
const OPTS = { ishomaWindowMin: 120 }

function plan(input: typeof INPUT_A): ShiftScheduleVersion {
  const p = planShiftChange(INITIAL_SCHEDULE, NOW_DS, input, OPTS)
  if (!p.ok) throw new Error(p.code)
  return p.version
}
const vA = plan(INPUT_A)
const vB = plan(INPUT_B)

async function insert(sql: Db, v: ShiftScheduleVersion, cancelled = false): Promise<void> {
  await sql`
    INSERT INTO shift_schedule
      (effective_from, transition_start, ds_start, ns_start, ds_ishoma_start, ns_ishoma_start,
       created_by, cancelled_at, cancelled_by)
    VALUES (${v.effectiveFrom}, ${v.transitionStart}, ${v.dsStart}, ${v.nsStart}, ${v.dsIshomaStart},
      ${v.nsIshomaStart}, 'admin', ${cancelled ? NOW_DS : null}, ${cancelled ? 'admin' : null})`
}

async function clean(sql: Db): Promise<void> {
  await sql`DELETE FROM shift_schedule WHERE effective_from <> '-infinity'`
}

describe('INITIAL_SCHEDULE', () => {
  it('INITIAL_SCHEDULE cocok dengan site.json', () => {
    const cfg = loadSiteConfig()
    const v = INITIAL_SCHEDULE[0] as ShiftScheduleVersion
    expect(cfg.shifts.find((s) => s.code === 'DS')?.start).toBe(v.dsStart)
    expect(cfg.shifts.find((s) => s.code === 'NS')?.start).toBe(v.nsStart)
    expect(cfg.schedule.ishoma.find((i) => i.shift === 'DS')?.window[0]).toBe(v.dsIshomaStart)
    expect(cfg.schedule.ishoma.find((i) => i.shift === 'NS')?.window[0]).toBe(v.nsIshomaStart)
  })
})

describe.skipIf(skip)('shift_schedule di DB', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('versi awal dari migration sama dengan INITIAL_SCHEDULE', async () => {
    const s = await withRollback(async (sql) => {
      await clean(sql)
      return loadShiftSchedule(sql)
    })
    expect(s).toEqual(INITIAL_SCHEDULE)
  })

  it('urut effective_from dan tanpa yang dibatalkan', async () => {
    const later: ShiftScheduleVersion = {
      ...INPUT_A,
      effectiveFrom: new Date('2026-11-20T23:00:00.000Z'),
      transitionStart: new Date('2026-11-20T10:00:00.000Z'),
    }
    const s = await withRollback(async (sql) => {
      await clean(sql)
      await insert(sql, later)
      await insert(sql, vB)
      await insert(sql, vA, true)
      return loadShiftSchedule(sql)
    })
    expect(s).toHaveLength(3)
    expect(s[0]?.effectiveFrom).toEqual(SCHEDULE_ORIGIN)
    expect(s[0]?.transitionStart).toBeNull()
    expect(s[1]).toEqual(vB)
    expect(s[2]).toEqual(later)
  })

  it('batal lalu simpan effective_from sama boleh, dua aktif sama ditolak', async () => {
    const err = await withRollback(async (sql) => {
      await clean(sql)
      await insert(sql, vA)
      await sql`UPDATE shift_schedule SET cancelled_at = now(), cancelled_by = 'admin'
        WHERE effective_from = ${vA.effectiveFrom}`
      await insert(sql, vA)
      expect(await loadShiftSchedule(sql)).toHaveLength(2)
      return insert(sql, vA).then(
        () => null,
        (e: unknown) => e,
      )
    })
    expect(String((err as Error | null)?.message)).toMatch(/shift_schedule_effective_from_key/)
  })

  it.each([
    ['DS >= NS', { dsStart: '18:00', nsStart: '06:00' }],
    ['menit bukan kelipatan 15', { dsStart: '06:10' }],
    ['ISHOMA bukan kelipatan 15', { nsIshomaStart: '23:40' }],
  ])('CHECK menolak %s', async (_label, patch) => {
    const err = await withRollback(async (sql) =>
      insert(sql, { ...vA, ...patch }).then(
        () => null,
        (e: unknown) => e,
      ),
    )
    expect(err).toBeInstanceOf(Error)
  })

  it('CHECK menolak versi tanpa transisi selain versi awal', async () => {
    const err = await withRollback(async (sql) =>
      insert(sql, { ...vA, transitionStart: null }).then(
        () => null,
        (e: unknown) => e,
      ),
    )
    expect(String((err as Error | null)?.message)).toMatch(/shift_schedule_transition_check/)
  })

  it('insertInitialShiftSchedule', async () => {
    const s = await withRollback(async (sql) => {
      await sql`DELETE FROM shift_schedule`
      await insertInitialShiftSchedule(sql)
      return loadShiftSchedule(sql)
    })
    expect(s).toEqual(INITIAL_SCHEDULE)
    // shift_close tanpa foreign key: kalau tertinggal, data seed baru langsung terkunci
    for (const t of ['shift_schedule', 'shift_close']) expect(ALL_TABLES).toContain(t)
    // view ke core: akun dan role milik semua site, seed satu site tidak boleh mengosongkannya
    // haul_plan: diimport dari Excel klien, seed tidak bisa membuatnya lagi
    for (const t of ['app_user', 'role', 'role_access', 'haul_plan']) expect(ALL_TABLES).not.toContain(t)
  })

  it('tabel kosong jadi INITIAL_SCHEDULE', async () => {
    const s = await withRollback(async (sql) => {
      await sql`DELETE FROM shift_schedule`
      return loadShiftSchedule(sql)
    })
    expect(s).toEqual(INITIAL_SCHEDULE)
  })
})

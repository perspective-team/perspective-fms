// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed, jalankan `make infra && make seed` dulu.
// Semua data uji dimasukkan di dalam withRollback, jadi DB tidak berubah. Di CI (postgres polos tanpa skema)
// tes dilewati kalau `CI` di-set; di lokal, DB yang belum siap bikin tes gagal supaya tidak diam-diam terlewat.
import type { SessionSummary } from '@fms/shared'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withRollback } from '../test-db'
import {
  closeSessionRow,
  closeSessionWithSummary,
  fillMissingHmEnd,
  openSessions,
  sessionSummary,
  unitKind,
  unitMaxHm,
} from './sessions'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Tanggal jauh di masa lalu supaya tidak ketemu data seed (histori 30 hari terakhir).
const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)

const DT = 'DT-101'
const LOADER = 'EX-01'
const OPR = 'OPR-1001'

async function insertCycle(
  sql: Db,
  o: { unit: string; loader?: string; at: string; payload: number; status?: string },
) {
  await sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
    VALUES (${o.unit}, ${o.loader ?? null}, 'OB', ${DAY}, 'DS', ${at(o.at)}, ${at(o.at)}, ${o.payload}, ${o.status ?? 'valid'})`
}

async function insertState(sql: Db, o: { unit: string; status: string; from: string; to: string | null }) {
  await sql`
    INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, source, shift_date, shift_code)
    VALUES (${o.unit}, ${o.status}, ${at(o.from)}, ${o.to ? at(o.to) : null}, 'auto', ${DAY}, 'DS')`
}

async function insertSession(
  sql: Db,
  o: {
    unit: string
    loginAt: Date
    logoutAt?: Date | null
    reason?: string | null
    hmLogout?: number | null
  },
): Promise<number> {
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout, end_reason, summary)
    VALUES (${o.unit}, ${OPR}, ${DAY}, 'DS', ${o.loginAt}, ${o.logoutAt ?? null}, 100.0, ${o.hmLogout ?? null},
            ${o.reason ?? null}, ${sql.json({ workSeconds: 3600, hmEnd: o.hmLogout ?? null } as never)})
    RETURNING id`
  if (!row) throw new Error('insert sesi gagal')
  return row.id
}

describe.skipIf(skip)('repo sesi (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  describe('withRollback', () => {
    it('mengembalikan nilai fn', async () => {
      const v = await withRollback(async (sql) => {
        const [r] = await sql<{ x: number }[]>`SELECT 7 AS x`
        return r?.x
      })
      expect(v).toBe(7)
    })

    it('melempar ulang error asli dari fn', async () => {
      await expect(
        withRollback(async () => {
          throw new Error('boom')
        }),
      ).rejects.toThrow('boom')
    })

    it('data yang di-insert dibatalkan', async () => {
      const id = await withRollback((sql) => insertSession(sql, { unit: DT, loginAt: at('01:00') }))
      const rows = await withRollback((sql) => sql`SELECT 1 FROM operator_session WHERE id = ${id}`)
      expect(rows.length).toBe(0)
    })
  })

  describe('unitKind', () => {
    it('loader, hauler, dan support', async () => {
      await withRollback(async (sql) => {
        expect(await unitKind(sql, LOADER)).toBe('loader')
        expect(await unitKind(sql, DT)).toBe('hauler')
        expect(await unitKind(sql, 'DZ-01')).toBe('support')
        expect(await unitKind(sql, 'LV-01')).toBe('support')
      })
    })
  })

  describe('sessionSummary', () => {
    const base = { from: at('06:00'), to: at('08:00'), hmStart: 100, hmEnd: 101.5 }

    it('hauler: hitung cycle valid di dalam rentang, produksi per material', async () => {
      await withRollback(async (sql) => {
        await insertCycle(sql, { unit: DT, at: '06:30', payload: 30.5 })
        await insertCycle(sql, { unit: DT, at: '07:10', payload: 31.25 })
        await insertCycle(sql, { unit: DT, at: '07:20', payload: 99, status: 'suspect' })
        await insertCycle(sql, { unit: DT, at: '08:00', payload: 40 }) // batas atas eksklusif
        await insertCycle(sql, { unit: DT, at: '05:59', payload: 40 }) // di luar rentang
        const s = await sessionSummary(sql, { unitId: DT, ...base })
        expect(s.unitKind).toBe('hauler')
        expect(s.cycles).toBe(2)
        expect(s.production).toEqual([{ material: 'OB', qty: 61.75, unit: 'BCM' }])
        expect(s.workSeconds).toBe(7200)
        expect(s.hmStart).toBe(100)
        expect(s.hmEnd).toBe(101.5)
      })
    })

    it('hauler tanpa cycle: cycles 0 dan production kosong (bukan null)', async () => {
      await withRollback(async (sql) => {
        const s = await sessionSummary(sql, { unitId: DT, ...base })
        expect(s.cycles).toBe(0)
        expect(s.production).toEqual([])
      })
    })

    it('loader: cycle dihitung dari loader_unit_id', async () => {
      await withRollback(async (sql) => {
        await insertCycle(sql, { unit: DT, loader: LOADER, at: '06:15', payload: 20 })
        await insertCycle(sql, { unit: 'DT-102', loader: LOADER, at: '06:45', payload: 22 })
        await insertCycle(sql, { unit: 'DT-103', loader: 'EX-02', at: '07:00', payload: 50 })
        const s = await sessionSummary(sql, { unitId: LOADER, ...base })
        expect(s.unitKind).toBe('loader')
        expect(s.cycles).toBe(2)
        expect(s.production).toEqual([{ material: 'OB', qty: 42, unit: 'BCM' }])
      })
    })

    it('support: cycles dan production null', async () => {
      await withRollback(async (sql) => {
        const s = await sessionSummary(sql, { unitId: 'DZ-01', ...base })
        expect(s.unitKind).toBe('support')
        expect(s.cycles).toBeNull()
        expect(s.production).toBeNull()
      })
    })

    it('status dipotong rentang sesi, interval terbuka dihitung sampai akhir rentang', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
        await insertState(sql, { unit: DT, status: 'operating', from: '05:00', to: '07:00' })
        await insertState(sql, { unit: DT, status: 'standby', from: '07:00', to: null })
        const s = await sessionSummary(sql, { unitId: DT, ...base })
        expect(s.statusSeconds).toEqual({ operating: 3600, standby: 3600 })
      })
    })

    it('akhir rentang sebelum awal: dijepit ke awal, workSeconds 0 dan statusSeconds tidak pernah negatif', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
        // interval yang melingkupi kedua batas: tanpa jepitan menghasilkan 06:00 - 08:00 = -7200
        await insertState(sql, { unit: DT, status: 'operating', from: '05:00', to: '09:00' })
        const s = await sessionSummary(sql, { unitId: DT, ...base, from: at('08:00'), to: at('06:00') })
        expect(s.workSeconds).toBe(0)
        expect(s.statusSeconds).toEqual({ operating: 0 })
      })
    })

    it('status: interval di luar rentang tidak dihitung, status sama dijumlahkan', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
        await insertState(sql, { unit: DT, status: 'operating', from: '04:00', to: '05:00' })
        await insertState(sql, { unit: DT, status: 'operating', from: '06:00', to: '06:30' })
        await insertState(sql, { unit: DT, status: 'delay', from: '06:30', to: '06:45' })
        await insertState(sql, { unit: DT, status: 'operating', from: '06:45', to: '09:00' })
        const s = await sessionSummary(sql, { unitId: DT, ...base })
        expect(s.statusSeconds).toEqual({ operating: 6300, delay: 900 })
      })
    })
  })

  describe('openSessions', () => {
    it('filter unit atau operator (OR), tanpa filter = semua sesi terbuka', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id IN (${DT}, 'DT-102')`
        const a = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        await insertSession(sql, {
          unit: 'DT-102',
          loginAt: at('05:00'),
          logoutAt: at('06:00'),
          reason: 'logout',
        })
        const byUnit = await openSessions(sql, { unitId: DT })
        expect(byUnit.map((r) => r.id)).toContain(a)
        const row = byUnit.find((r) => r.id === a)
        expect(row).toMatchObject({
          unitId: DT,
          operatorId: OPR,
          shiftDate: DAY,
          shiftCode: 'DS',
          hmLogin: 100,
        })
        expect(row?.loginAt).toEqual(at('05:00'))
        const byOpr = await openSessions(sql, { operatorId: OPR })
        expect(byOpr.map((r) => r.id)).toContain(a)
        const all = await openSessions(sql)
        expect(all.map((r) => r.id)).toContain(a)
        // sesi yang sudah ditutup tidak ikut
        expect(all.every((r) => r.unitId !== 'DT-102')).toBe(true)
        const none = await openSessions(sql, { unitId: 'DT-102' })
        expect(none).toEqual([])
      })
    })
  })

  describe('closeSessionRow', () => {
    const summary = (hmEnd: number | null): SessionSummary => ({
      workSeconds: 3600,
      statusSeconds: { operating: 3000 },
      cycles: 1,
      production: [{ material: 'OB', qty: 30, unit: 'BCM' }],
      unitKind: 'hauler',
      hmStart: 100,
      hmEnd,
    })

    it('menutup sekali, panggilan kedua false dan kolom tidak berubah', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        const first = await closeSessionRow(sql, {
          id,
          at: at('06:00'),
          reason: 'shift_end',
          hm: 101,
          hmSource: 'operator',
          summary: summary(101),
        })
        expect(first).toBe(true)
        const second = await closeSessionRow(sql, {
          id,
          at: at('07:00'),
          reason: 'timeout',
          hm: 999,
          hmSource: null,
          summary: summary(999),
        })
        expect(second).toBe(false)
        const [r] = await sql<
          {
            logoutAt: Date
            endReason: string
            hmLogout: number
            hmLogoutSource: string
            summary: SessionSummary
          }[]
        >`SELECT logout_at, end_reason, hm_logout, hm_logout_source, summary FROM operator_session WHERE id = ${id}`
        expect(r?.logoutAt).toEqual(at('06:00'))
        expect(r?.endReason).toBe('shift_end')
        expect(r?.hmLogout).toBe(101)
        expect(r?.hmLogoutSource).toBe('operator')
        expect(r?.summary.hmEnd).toBe(101)
      })
    })

    it('hm null dan hmSource null disimpan apa adanya', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        expect(
          await closeSessionRow(sql, {
            id,
            at: at('06:00'),
            reason: 'replaced',
            hm: null,
            hmSource: null,
            summary: summary(null),
          }),
        ).toBe(true)
        const [r] = await sql<
          { hmLogout: number | null; hmLogoutSource: string | null; endReason: string }[]
        >`
          SELECT hm_logout, hm_logout_source, end_reason FROM operator_session WHERE id = ${id}`
        expect(r).toEqual({ hmLogout: null, hmLogoutSource: null, endReason: 'replaced' })
      })
    })
  })

  describe('unitMaxHm', () => {
    it('sesi lebih baru tanpa HM tidak menyembunyikan HM sesi lama', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        await insertSession(sql, { unit: DT, loginAt: at('01:00'), logoutAt: at('02:00'), hmLogout: 130 })
        const newer = await insertSession(sql, { unit: DT, loginAt: at('03:00'), logoutAt: at('04:00') })
        await sql`UPDATE operator_session SET hm_login = NULL WHERE id = ${newer}`
        const current = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        expect(await unitMaxHm(sql, { unitId: DT, excludeSessionId: current })).toBe(130)
      })
    })

    it('ambil terbesar dari HM awal dan akhir semua sesi lain, sesi sendiri tidak dihitung', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        await insertSession(sql, { unit: DT, loginAt: at('01:00'), logoutAt: at('02:00') }) // hm_login 100
        const current = await insertSession(sql, { unit: DT, loginAt: at('05:00'), hmLogout: 999 })
        expect(await unitMaxHm(sql, { unitId: DT, excludeSessionId: current })).toBe(100)
      })
    })

    it('tidak ada HM sama sekali: null', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const current = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        expect(await unitMaxHm(sql, { unitId: DT, excludeSessionId: current })).toBeNull()
      })
    })
  })

  describe('closeSessionWithSummary', () => {
    async function openRow(sql: Db) {
      await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
      await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
      const id = await insertSession(sql, { unit: DT, loginAt: at('06:00') })
      await insertState(sql, { unit: DT, status: 'operating', from: '06:00', to: null })
      const [row] = await openSessions(sql, { unitId: DT })
      if (!row || row.id !== id) throw new Error('sesi uji tidak ditemukan')
      return row
    }

    it('replaced dengan tablet terakhir aktif lebih awal: rentang kerja berhenti di terakhir aktif', async () => {
      await withRollback(async (sql) => {
        const session = await openRow(sql)
        const r = await closeSessionWithSummary(sql, {
          session,
          at: at('10:00'),
          reason: 'replaced',
          hm: null,
          hmSource: null,
          lastSeenAt: at('08:00'),
        })
        expect(r.closed).toBe(true)
        expect(r.summary.workSeconds).toBe(7200)
        expect(r.summary.statusSeconds).toEqual({ operating: 7200 })
        expect(r.summary.hmStart).toBe(100)
        expect(r.summary.hmEnd).toBeNull()
        const [row] = await sql<
          { logoutAt: Date; endReason: string; summary: SessionSummary }[]
        >`SELECT logout_at, end_reason, summary FROM operator_session WHERE id = ${session.id}`
        // logout_at tetap jam penutupan, hanya jendela kerja yang dipotong
        expect(row?.logoutAt).toEqual(at('10:00'))
        expect(row?.endReason).toBe('replaced')
        expect(row?.summary.workSeconds).toBe(7200)
      })
    })

    it('terakhir aktif sebelum login: rentang dijepit ke login, tidak ada angka negatif', async () => {
      await withRollback(async (sql) => {
        const session = await openRow(sql)
        const r = await closeSessionWithSummary(sql, {
          session,
          at: at('10:00'),
          reason: 'replaced',
          hm: null,
          hmSource: null,
          lastSeenAt: at('05:00'),
        })
        expect(r.summary.workSeconds).toBe(0)
        expect(Object.values(r.summary.statusSeconds).every((v) => v >= 0)).toBe(true)
      })
    })

    it('shift_end mengabaikan terakhir aktif dan menyimpan HM akhir operator', async () => {
      await withRollback(async (sql) => {
        const session = await openRow(sql)
        const r = await closeSessionWithSummary(sql, {
          session,
          at: at('10:00'),
          reason: 'shift_end',
          hm: 104.5,
          hmSource: 'operator',
          lastSeenAt: at('08:00'),
        })
        expect(r.closed).toBe(true)
        expect(r.summary.workSeconds).toBe(14400)
        expect(r.summary.hmEnd).toBe(104.5)
        const [row] = await sql<
          { hmLogout: number; hmLogoutSource: string }[]
        >`SELECT hm_logout, hm_logout_source FROM operator_session WHERE id = ${session.id}`
        expect(row).toEqual({ hmLogout: 104.5, hmLogoutSource: 'operator' })
      })
    })

    it('tanpa terakhir aktif: pakai jam penutupan; sesi yang sudah tertutup closed false', async () => {
      await withRollback(async (sql) => {
        const session = await openRow(sql)
        const p = {
          session,
          at: at('09:00'),
          reason: 'timeout' as const,
          hm: null,
          hmSource: null,
          lastSeenAt: null,
        }
        const first = await closeSessionWithSummary(sql, p)
        expect(first.closed).toBe(true)
        expect(first.summary.workSeconds).toBe(10800)
        const second = await closeSessionWithSummary(sql, { ...p, at: at('11:00') })
        expect(second.closed).toBe(false)
      })
    })
  })

  describe('fillMissingHmEnd', () => {
    it('mengisi HM akhir sesi replaced yang kosong dan menandai sumbernya', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'replaced',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        const filled = await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150.5 })
        expect(filled).toBe(old)
        const [r] = await sql<
          { hmLogout: number; hmLogoutSource: string; summary: { hmEnd: number; workSeconds: number } }[]
        >`
          SELECT hm_logout, hm_logout_source, summary FROM operator_session WHERE id = ${old}`
        expect(r?.hmLogout).toBe(150.5)
        expect(r?.hmLogoutSource).toBe('next_operator')
        expect(r?.summary.hmEnd).toBe(150.5)
        expect(r?.summary.workSeconds).toBe(3600)
        // sesi berjalan tidak tersentuh
        const [cur] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${current}`
        expect(cur?.hmLogout).toBeNull()
      })
    })

    it('timeout juga diisi, dan summary kosong tidak bikin gagal', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'timeout',
        })
        await sql`UPDATE operator_session SET summary = NULL WHERE id = ${old}`
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 12 })).toBe(old)
        const [r] = await sql<
          { summary: { hmEnd: number } }[]
        >`SELECT summary FROM operator_session WHERE id = ${old}`
        expect(r?.summary.hmEnd).toBe(12)
      })
    })

    it('sesi shift_end tidak tersentuh (null)', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'shift_end',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBeNull()
        const [r] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${old}`
        expect(r?.hmLogout).toBeNull()
      })
    })

    it('hanya sesi terakhir yang dilihat: replaced lama tidak diisi kalau sesi terakhir shift_end', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const older = await insertSession(sql, {
          unit: DT,
          loginAt: at('00:00'),
          logoutAt: at('01:00'),
          reason: 'replaced',
        })
        await insertSession(sql, {
          unit: DT,
          loginAt: at('01:30'),
          logoutAt: at('02:00'),
          reason: 'shift_end',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBeNull()
        const [r] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${older}`
        expect(r?.hmLogout).toBeNull()
      })
    })

    it('HM yang sudah terisi tidak ditimpa', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'replaced',
          hmLogout: 120,
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBeNull()
        const [r] = await sql<
          { hmLogout: number }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${old}`
        expect(r?.hmLogout).toBe(120)
      })
    })
  })
})

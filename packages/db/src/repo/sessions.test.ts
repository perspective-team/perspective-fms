// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed, jalankan `make infra && make seed` dulu.
// Semua data uji dimasukkan di dalam withRollback, jadi DB tidak berubah. Di CI (postgres polos tanpa skema)
// tes dilewati kalau `CI` di-set; di lokal, DB yang belum siap bikin tes gagal supaya tidak diam-diam terlewat.
import { shiftAt, tabletShift } from '@fms/domain'
import type { SessionSummary } from '@fms/shared'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withRollback } from '../test-db'
import {
  closeEndedSimSessions,
  closeSessionRow,
  closeSessionWithSummary,
  closeSimSession,
  fillMissingHmEnd,
  openSessions,
  openSimSession,
  sessionSummary,
  simP2h,
  tabletRitase,
  unitKind,
  unitKindOf,
  unitMaxHm,
} from './sessions'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Tanggal jauh di masa lalu supaya tidak ketemu data seed (histori 30 hari terakhir).
const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)

const DT = 'DT-101'
// data demo tidak punya excavator lagi (fleet dikunci front): alat muat dibuat di transaksi tes
const LOADER = 'EX-T1'
async function addLoaders(sql: Db) {
  await sql`INSERT INTO unit (id, model_id, class, role)
            VALUES ('EX-T1', 'PC850-8', 'excavator', 'loader'), ('EX-T2', 'PC850-8', 'excavator', 'loader')`
}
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
    hmLogin?: number | null
    source?: 'tablet' | 'sim'
    operator?: string
    shiftCode?: 'DS' | 'NS'
  },
): Promise<number> {
  const hmLogin = o.hmLogin === undefined ? 100.0 : o.hmLogin
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout, end_reason, summary, source)
    VALUES (${o.unit}, ${o.operator ?? OPR}, ${DAY}, ${o.shiftCode ?? 'DS'}, ${o.loginAt}, ${o.logoutAt ?? null}, ${hmLogin},
            ${o.hmLogout ?? null}, ${o.reason ?? null},
            ${sql.json({ workSeconds: 3600, hmEnd: o.hmLogout ?? null } as never)}, ${o.source ?? 'tablet'})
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
        await addLoaders(sql)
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
        await addLoaders(sql)
        await insertCycle(sql, { unit: DT, loader: LOADER, at: '06:15', payload: 20 })
        await insertCycle(sql, { unit: 'DT-102', loader: LOADER, at: '06:45', payload: 22 })
        await insertCycle(sql, { unit: 'DT-103', loader: 'EX-T2', at: '07:00', payload: 50 })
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

  describe('unitKindOf dan simP2h', () => {
    it('aturan sama dengan unitKind SQL', async () => {
      expect(unitKindOf('loader', 'excavator')).toBe('loader')
      expect(unitKindOf(null, 'dump_truck')).toBe('hauler')
      expect(unitKindOf(null, 'dozer')).toBe('support')
      expect(unitKindOf('support', 'dump_truck')).toBe('support')
      await withRollback(async (sql) => {
        const units = await sql<{ id: string; role: string | null; class: string }[]>`
          SELECT id, role, class FROM unit`
        for (const u of units) expect(unitKindOf(u.role, u.class)).toBe(await unitKind(sql, u.id))
      })
    })

    it('simP2h lolos tanpa poin', () => {
      const t = new Date('2020-03-02T06:00:00Z')
      expect(simP2h(t)).toEqual({
        items: {},
        reasons: {},
        hm: null,
        note: null,
        at: t.toISOString(),
        failed: [],
        source: 'sim',
      })
    })
  })

  describe('sesi per sumber', () => {
    const OPR2 = 'OPR-1002'
    const OPR3 = 'OPR-1003'
    async function clean(sql: Db) {
      await sql`DELETE FROM operator_session WHERE unit_id IN (${DT}, 'DT-102', 'DT-103')
                OR operator_id IN (${OPR}, ${OPR2}, ${OPR3})`
    }

    it('openSessions: filter source di-AND dengan unit/operator', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const sim1 = await insertSession(sql, {
          unit: DT,
          loginAt: at('05:00'),
          source: 'sim',
          operator: OPR2,
        })
        const tab1 = await insertSession(sql, { unit: DT, loginAt: at('05:10') })
        const sim2 = await insertSession(sql, {
          unit: 'DT-102',
          loginAt: at('05:00'),
          source: 'sim',
          operator: OPR3,
        })
        const a = await openSessions(sql, { unitId: DT, source: 'sim' })
        expect(a.map((r) => r.id)).toEqual([sim1])
        expect(a[0]?.source).toBe('sim')
        const t = await openSessions(sql, { source: 'tablet' })
        expect(t.map((r) => r.id)).toContain(tab1)
        expect(t.every((r) => r.source === 'tablet')).toBe(true)
        const all = await openSessions(sql, { unitId: DT, operatorId: OPR3 })
        expect(all.map((r) => r.id).sort()).toEqual([sim1, tab1, sim2].sort())
      })
    })

    it('openSimSession: buat, ulang, tablet menghalangi, ganti sim lain', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const p = { unitId: DT, operatorId: OPR, at: at('06:10'), shiftDate: DAY, shiftCode: 'DS' as const }
        const first = await openSimSession(sql, p)
        expect(first).toMatchObject({ created: true })
        expect(first?.operatorName).toBeTruthy()
        const [row] = await sql<
          { source: string; hmLogin: number | null; p2h: { failed: string[]; source: string } }[]
        >`SELECT source, hm_login, p2h FROM operator_session WHERE id = ${first?.id ?? 0}`
        expect(row).toMatchObject({ source: 'sim', hmLogin: null })
        expect(row?.p2h.failed).toEqual([])
        expect(row?.p2h.source).toBe('sim')

        const again = await openSimSession(sql, p)
        expect(again).toMatchObject({ id: first?.id, created: false })
        const n = await sql`SELECT 1 FROM operator_session WHERE unit_id = ${DT} AND source = 'sim'`
        expect(n.length).toBe(1)

        // sim operator lain di unit yang sama: yang lama ditutup replaced di `at`
        const other = await openSimSession(sql, { ...p, operatorId: OPR2, at: at('07:00') })
        expect(other).toMatchObject({ created: true })
        const [old] = await sql<
          { logoutAt: Date; endReason: string; hmLogout: number | null }[]
        >`SELECT logout_at, end_reason, hm_logout FROM operator_session WHERE id = ${first?.id ?? 0}`
        expect(old).toEqual({ logoutAt: at('07:00'), endReason: 'replaced', hmLogout: null })

        // ulang dengan login_at sama setelah sesi ditutup: tidak dibuat lagi
        const replay = await openSimSession(sql, p)
        expect(replay).toMatchObject({ id: first?.id, created: false })
      })
    })

    it('openSimSession: null kalau unit atau operator dipegang tablet', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        await insertSession(sql, { unit: DT, loginAt: at('05:00'), operator: OPR3 })
        const p = { unitId: DT, operatorId: OPR, at: at('06:10'), shiftDate: DAY, shiftCode: 'DS' as const }
        expect(await openSimSession(sql, p)).toBeNull()
        await insertSession(sql, { unit: 'DT-103', loginAt: at('05:00'), operator: OPR2 })
        expect(await openSimSession(sql, { ...p, unitId: 'DT-102', operatorId: OPR2 })).toBeNull()
        const n =
          await sql`SELECT 1 FROM operator_session WHERE source = 'sim' AND unit_id IN (${DT}, 'DT-102')`
        expect(n.length).toBe(0)
      })
    })

    it('closeSimSession: shift_end tanpa HM, kedua kali null', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const s = await openSimSession(sql, {
          unitId: DT,
          operatorId: OPR,
          at: at('06:00'),
          shiftDate: DAY,
          shiftCode: 'DS',
        })
        const closed = await closeSimSession(sql, { unitId: DT, operatorId: OPR, at: at('10:00') })
        expect(closed?.id).toBe(s?.id)
        expect(closed?.source).toBe('sim')
        const [r] = await sql<
          { endReason: string; hmLogout: number | null; summary: SessionSummary }[]
        >`SELECT end_reason, hm_logout, summary FROM operator_session WHERE id = ${s?.id ?? 0}`
        expect(r?.endReason).toBe('shift_end')
        expect(r?.hmLogout).toBeNull()
        expect(r?.summary.workSeconds).toBe(4 * 3600)
        expect(await closeSimSession(sql, { unitId: DT, operatorId: OPR, at: at('11:00') })).toBeNull()
      })
    })

    it('closeEndedSimSessions: cuma sim yang shift-nya sudah lewat', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const ds = await insertSession(sql, {
          unit: DT,
          loginAt: new Date('2020-03-01T22:10:00Z'),
          source: 'sim',
          hmLogin: null,
        })
        const ns = await insertSession(sql, {
          unit: 'DT-102',
          loginAt: new Date('2020-03-02T10:10:00Z'),
          source: 'sim',
          operator: OPR2,
          shiftCode: 'NS',
          hmLogin: null,
        })
        const tab = await insertSession(sql, {
          unit: 'DT-103',
          loginAt: new Date('2020-03-01T22:10:00Z'),
          operator: OPR3,
        })
        const list = await closeEndedSimSessions(sql, { now: new Date('2020-03-02T12:00:00Z') })
        expect(list.map((r) => r.id)).toEqual([ds])
        const rows = await sql<{ id: number; logoutAt: Date | null; endReason: string | null }[]>`
          SELECT id, logout_at, end_reason FROM operator_session WHERE id IN (${ds}, ${ns}, ${tab}) ORDER BY id`
        const byId = new Map(rows.map((r) => [r.id, r]))
        expect(byId.get(ds)).toMatchObject({
          logoutAt: new Date('2020-03-02T10:00:00Z'),
          endReason: 'shift_end',
        })
        expect(byId.get(ns)?.logoutAt).toBeNull()
        expect(byId.get(tab)?.logoutAt).toBeNull()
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

    it('mengabaikan sesi sim', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        await insertSession(sql, { unit: DT, loginAt: at('01:00'), logoutAt: at('02:00'), hmLogout: 130 })
        await insertSession(sql, {
          unit: DT,
          loginAt: at('02:00'),
          logoutAt: at('03:00'),
          hmLogout: 999,
          source: 'sim',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        expect(await unitMaxHm(sql, { unitId: DT, excludeSessionId: current })).toBe(130)
      })
    })

    it('HM dibetulkan control room jadi awal baru: HM sesi sebelum itu diabaikan, sesudahnya dihitung', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          hmLogin: 5290,
          hmLogout: 5300,
        })
        await sql`UPDATE unit SET hm_set = 5100, hm_set_at = ${at('02:30')} WHERE id = ${DT}`
        const current = await insertSession(sql, { unit: DT, loginAt: at('05:00') })
        const max = () => unitMaxHm(sql, { unitId: DT, excludeSessionId: current })
        expect(await max()).toBe(5100)
        await insertSession(sql, {
          unit: DT,
          loginAt: at('02:00'),
          logoutAt: at('04:00'),
          hmLogin: 5300,
          hmLogout: 5104,
        })
        expect(await max()).toBe(5104)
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

  // kasus di tabel rancangan 24 Des: hari produksi 06.00 sampai 06.00 WITA (22.00Z sampai 22.00Z)
  describe('tabletRitase', () => {
    const B = 'OPR-1002'
    /** `n` ritase berjarak semenit mulai `end` (UTC). Shift dari waktu buang, sama dengan worker. */
    const trips = async (
      sql: Db,
      end: string,
      n: number,
      o: { op?: string | null; unit?: string; status?: string } = {},
    ) => {
      for (let i = 0; i < n; i++) {
        const d = new Date(new Date(end).getTime() + i * 60_000)
        const s = shiftAt(d)
        await sql`
          INSERT INTO cycle (unit_id, operator_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
          VALUES (${o.unit ?? DT}, ${o.op === undefined ? OPR : o.op}, 'OB', ${s.shiftDate}, ${s.code},
                  ${new Date(d.getTime() - 1_200_000)}, ${d}, 30, ${o.status ?? 'valid'})`
      }
    }
    /** angka yang tampil di tablet pada jam `now` untuk sesi shift `code` hari DAY */
    const shown = (sql: Db, now: string, code: 'DS' | 'NS' = 'DS', operatorId = OPR, unitId = DT) => {
      const s = tabletShift({ shiftDate: DAY, shiftCode: code }, new Date(now))
      return tabletRitase(sql, { operatorId, unitId, shiftDate: s.shiftDate, shiftCode: s.code })
    }

    it('shift siang: 18 ritase, yang tidak valid dan milik operator lain tidak dihitung', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-02T01:00:00Z', 18)
        await trips(sql, '2020-03-02T02:00:00Z', 1, { status: 'suspect' })
        await trips(sql, '2020-03-02T03:00:00Z', 1, { op: B, unit: 'DT-102' })
        expect(await shown(sql, '2020-03-02T08:00:00Z')).toEqual({
          operatorDay: 18,
          operatorShift: 18,
          unitDay: 18,
        })
      })
    })

    it('shift malam: 9 sebelum dan 8 sesudah tengah malam = 17, tidak reset jam 00.00', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-02T12:00:00Z', 9)
        await trips(sql, '2020-03-02T17:00:00Z', 8)
        expect(await shown(sql, '2020-03-02T20:00:00Z', 'NS')).toMatchObject({
          operatorDay: 17,
          operatorShift: 17,
        })
      })
    })

    it('operator sama lanjut ke shift 2: 18 siang + 5 malam = 23 sehari, shift ini 5, di unit mana pun', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-02T01:00:00Z', 18, { unit: 'DT-102' })
        await trips(sql, '2020-03-02T12:00:00Z', 5)
        // satu login dari shift siang: yang tampil ikut shift sekarang
        expect(await shown(sql, '2020-03-02T13:00:00Z')).toEqual({
          operatorDay: 23,
          operatorShift: 5,
          unitDay: 5,
        })
      })
    })

    it('operator B mengambil unit sesudah 18 ritase A: B mulai 0, total unit lanjut', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-02T01:00:00Z', 18)
        const b = () => shown(sql, '2020-03-02T13:00:00Z', 'NS', B)
        expect(await b()).toEqual({ operatorDay: 0, operatorShift: 0, unitDay: 18 })
        await trips(sql, '2020-03-02T12:00:00Z', 2, { op: B })
        // ritase tanpa operator tetap ritase unit
        await trips(sql, '2020-03-02T12:30:00Z', 1, { op: null })
        expect(await b()).toEqual({ operatorDay: 2, operatorShift: 2, unitDay: 21 })
        expect(
          await tabletRitase(sql, { operatorId: null, unitId: DT, shiftDate: DAY, shiftCode: 'NS' }),
        ).toEqual({ operatorDay: 0, operatorShift: 0, unitDay: 21 })
      })
    })

    it('muat 05.50 selesai buang 06.10: masuk hari baru, 18 kemarin tidak ikut', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-01T12:00:00Z', 18)
        await trips(sql, '2020-03-01T22:10:00Z', 1)
        expect(await shown(sql, '2020-03-01T22:11:00Z')).toEqual({
          operatorDay: 1,
          operatorShift: 1,
          unitDay: 1,
        })
      })
    })

    it('login awal 05.30 untuk shift siang, buang 05.50: milik kemarin, tetap 0', async () => {
      await withRollback(async (sql) => {
        await trips(sql, '2020-03-01T21:50:00Z', 1)
        expect(await shown(sql, '2020-03-01T21:51:00Z')).toEqual({
          operatorDay: 0,
          operatorShift: 0,
          unitDay: 0,
        })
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

    it('shift sesi itu sudah ditutup control room: tidak diisi', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'timeout',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('11:00'), shiftCode: 'NS' })
        await sql`
          INSERT INTO shift_close (shift_date, shift_code, closed_by, closed_at)
          VALUES (${DAY}, 'DS', 'dispatcher', ${at('10:30')})`
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBeNull()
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

    it('sesi shift_end tanpa HM (unit belum punya angka HM saat ditutup) diisi HM awal berikutnya', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'shift_end',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBe(old)
        const [r] = await sql<{ hmLogout: number | null; src: string | null }[]>`
          SELECT hm_logout, hm_logout_source AS src FROM operator_session WHERE id = ${old}`
        expect(r).toMatchObject({ hmLogout: 150, src: 'next_operator' })
      })
    })

    it('sesi shift_end yang sudah punya HM akhir tidak ditimpa', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const old = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'shift_end',
          hmLogout: 120,
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBeNull()
        const [r] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${old}`
        expect(r?.hmLogout).toBe(120)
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
        const last = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:30'),
          logoutAt: at('02:00'),
          reason: 'shift_end',
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBe(last)
        const [r] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${older}`
        expect(r?.hmLogout).toBeNull()
      })
    })

    it('sesi sim tidak diisi: yang terisi sesi tablet replaced sebelumnya', async () => {
      await withRollback(async (sql) => {
        await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
        const tablet = await insertSession(sql, {
          unit: DT,
          loginAt: at('00:00'),
          logoutAt: at('01:00'),
          reason: 'replaced',
        })
        const sim = await insertSession(sql, {
          unit: DT,
          loginAt: at('01:00'),
          logoutAt: at('02:00'),
          reason: 'replaced',
          source: 'sim',
          hmLogin: null,
        })
        const current = await insertSession(sql, { unit: DT, loginAt: at('03:00') })
        expect(await fillMissingHmEnd(sql, { unitId: DT, currentSessionId: current, hm: 150 })).toBe(tablet)
        const [r] = await sql<
          { hmLogout: number | null }[]
        >`SELECT hm_logout FROM operator_session WHERE id = ${sim}`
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

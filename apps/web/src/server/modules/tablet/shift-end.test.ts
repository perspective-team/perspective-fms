// Tes Shift selesai: HM akhir ketikan operator atau dari sistem, tutup sesi dengan ringkasan, tahan unit, logout teknis.
// Redis, ops/sim, dan cookie di-mock; sesi dan ringkasan ke DB lokal lewat withRollback
// (butuh `make infra && make seed`).
import { type Db, openSessions } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import type { SimCommand } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let simTime: string | null = null
/** HM telemetri unit di Redis (`live:unit:*`), null = belum terbaca */
let liveHm: number | null = null
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (key: string) =>
    key.startsWith('live:unit:') && liveHm !== null ? JSON.stringify({ hm: liveHm }) : null,
  ),
  hget: vi.fn(async () => simTime),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async (ev: { type: string; data: Record<string, unknown> }) => {
    uiEvents.push(ev)
  }),
}))
const uiEvents: { type: string; data: Record<string, unknown> }[] = []
const operatorChanged = () => uiEvents.filter((e) => e.type === 'operator_changed').map((e) => e.data)

// semua query service jalan di transaksi tes yang dibatalkan
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const destroy = vi.fn()
const cookie = {
  destroy,
  save: async () => {},
  siteId: 'bka',
  unitId: 'DT-101',
  operatorId: 'OPR-1001',
  sessionId: 0,
}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))

const openBreakdown = vi.fn<(unitId: string) => Promise<number | null>>(async () => null)
vi.mock('@/server/modules/breakdowns/breakdowns.repository', async (orig) => ({
  ...(await orig<object>()),
  openBreakdownForUnit: (unitId: string) => openBreakdown(unitId),
}))

const { shiftEnd, shiftSummary, logout } = await import('./tablet.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const DT = 'DT-101'
const OPR = 'OPR-1001'

const statusSets = () => published.filter((e) => e.type === 'status_set')
const holds = () => published.filter((e) => e.type === 'operator_session' && e.hold === true)

beforeEach(() => {
  simTime = at('10:00').toISOString() // login 06.00, jadi kerja 4 jam
  liveHm = null
  published.length = 0
  simSent.length = 0
  uiEvents.length = 0
  destroy.mockClear()
  openBreakdown.mockReset()
  openBreakdown.mockResolvedValue(null)
})

describe.skipIf(skip)('shift selesai (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  /** Sesi terbuka di DT-101: login 06.00, HM awal 100 (atau null), unit operating sejak login. */
  async function seed(sql: Db, hmLogin: number | null = 100) {
    current = sql
    await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
    await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login)
      VALUES (${DT}, ${OPR}, ${DAY}, 'DS', ${at('06:00')}, ${hmLogin}) RETURNING id`
    await sql`
      INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, source, shift_date, shift_code)
      VALUES (${DT}, 'operating', ${at('06:00')}, NULL, 'auto', ${DAY}, 'DS')`
    const sessionId = row?.id ?? 0
    cookie.sessionId = sessionId
    return { t: { siteId: 'bka', unitId: DT, operatorId: OPR, sessionId }, sessionId }
  }

  const rowOf = async (sql: Db, id: number) => {
    const [r] = await sql<
      {
        logoutAt: Date | null
        endReason: string | null
        hmLogout: number | null
        hmLogoutSource: string | null
      }[]
    >`SELECT logout_at, end_reason, hm_logout, hm_logout_source FROM operator_session WHERE id = ${id}`
    return r
  }

  describe('shiftSummary', () => {
    it('ringkasan sampai sekarang tanpa menutup sesi', async () => {
      await withRollback(async (sql) => {
        const { t } = await seed(sql)
        simTime = at('10:00').toISOString()
        const r = await shiftSummary(t)
        expect(r.summary.workSeconds).toBe(14400)
        expect(r.summary.hmStart).toBe(100)
        expect(r.summary.hmEnd).toBeNull()
        expect(r.hmStart).toBe(100)
        expect(r.loginAt).toBe(at('06:00').toISOString())
        expect(r.endsAt).toBe(new Date(`${DAY}T10:00:00.000Z`).toISOString()) // DS selesai 18.00 WITA = 10.00 UTC
        expect(r.hmEnd).toBe(100) // belum ada telemetri: HM awal sesi
        expect((await rowOf(sql, t.sessionId))?.logoutAt).toBeNull()
        expect(r.shiftCode).toBe('DS')
        expect(r.shiftName).toBe('Shift Siang')
      })
    })

    it('lembur lewat jam ganti shift: nama shift tetap shift milik sesi, bukan shift sekarang', async () => {
      await withRollback(async (sql) => {
        const { t } = await seed(sql)
        simTime = at('11:00').toISOString() // 19.00 WITA, sekarang sudah Shift Malam
        const r = await shiftSummary(t)
        expect(r.shiftCode).toBe('DS')
        expect(r.shiftName).toBe('Shift Siang')
        expect(r.shiftDate).toBe(DAY)
      })
    })
  })

  describe('shiftEnd: HM akhir ketikan operator (Abel 16 Des)', () => {
    it('HM di bawah HM awal: 400 HM_BELOW_START, sesi masih terbuka', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql)
        const err = await shiftEnd(t, 99.9, false).catch((e: unknown) => e)
        expect(err).toMatchObject({
          status: 400,
          code: 'HM_BELOW_START',
          message: 'HM akhir 99,9 lebih kecil dari HM awal (100,0). Cek lagi angka di HM meter.',
        })
        expect((await rowOf(sql, sessionId))?.logoutAt).toBeNull()
        expect(published).toEqual([])
        expect(destroy).not.toHaveBeenCalled()
      })
    })

    it('HM awal kosong: batas bawah HM terakhir unit dari sesi lain', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql, null)
        await sql`
          INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout)
          VALUES (${DT}, ${OPR}, '2020-03-01', 'DS', ${new Date('2020-03-01T06:00:00Z')}, ${new Date('2020-03-01T10:00:00Z')}, 200, 210)`
        await expect(shiftEnd(t, 209.9, false)).rejects.toMatchObject({
          status: 400,
          code: 'HM_BELOW_START',
          message: 'HM akhir 209,9 lebih kecil dari HM terakhir unit (210,0). Cek lagi angka di HM meter.',
        })
        expect((await rowOf(sql, sessionId))?.logoutAt).toBeNull()
        // di atas batas bawah: lolos tanpa cek selisih besar (tidak ada HM awal sesi ini)
        await shiftEnd(t, 500, false)
        expect(await rowOf(sql, sessionId)).toMatchObject({ hmLogout: 500, hmLogoutSource: 'operator' })
      })
    })

    it('selisih besar tanpa konfirmasi: 400 HM_LARGE_GAP; dengan confirmLargeGap sukses', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql)
        const err = await shiftEnd(t, 110, false).catch((e: unknown) => e)
        expect(err).toMatchObject({
          status: 400,
          code: 'HM_LARGE_GAP',
          message: 'Selisih HM 10,0 jam, padahal kerja 4,0 jam. Cek lagi HM meter, lalu konfirmasi.',
        })
        expect((await rowOf(sql, sessionId))?.logoutAt).toBeNull()
        const r = await shiftEnd(t, 110, true)
        expect(r.summary.hmEnd).toBe(110)
        expect(await rowOf(sql, sessionId)).toMatchObject({
          endReason: 'shift_end',
          hmLogoutSource: 'operator',
        })
      })
    })

    it('isian sama dengan HM sistem (operator tidak mengganti): sumber system', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql)
        liveHm = 104.5
        await shiftEnd(t, 104.5, false)
        expect(await rowOf(sql, sessionId)).toMatchObject({ hmLogout: 104.5, hmLogoutSource: 'system' })
      })
    })
  })

  describe('shiftEnd: tanpa isian, HM akhir dari sistem (meeting 11 Des)', () => {
    it('HM telemetri lebih besar dari HM awal: itu yang disimpan, sumber system', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql)
        liveHm = 104.46
        expect((await shiftSummary(t)).hmEnd).toBe(104.5)
        const r = await shiftEnd(t)
        expect(r.summary.hmEnd).toBe(104.5)
        expect(await rowOf(sql, sessionId)).toMatchObject({ hmLogout: 104.5, hmLogoutSource: 'system' })
      })
    })

    it('telemetri tertinggal dari HM terakhir sesi lain: HM tidak pernah mundur', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql, null)
        await sql`
          INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout)
          VALUES (${DT}, ${OPR}, '2020-03-01', 'DS', ${new Date('2020-03-01T06:00:00Z')}, ${new Date('2020-03-01T10:00:00Z')}, 200, 210)`
        liveHm = 150
        await shiftEnd(t)
        expect(await rowOf(sql, sessionId)).toMatchObject({ hmLogout: 210, hmLogoutSource: 'system' })
      })
    })

    it('unit tanpa angka HM sama sekali: tetap bisa ditutup, HM akhir kosong', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql, null)
        const r = await shiftEnd(t)
        expect(r.summary.hmEnd).toBeNull()
        expect(await rowOf(sql, sessionId)).toMatchObject({
          endReason: 'shift_end',
          hmLogout: null,
          hmLogoutSource: null,
        })
      })
    })
  })

  describe('shiftEnd: tutup sesi', () => {
    it('sukses: baris ditutup, ringkasan, unit ditahan, cookie dihancurkan', async () => {
      await withRollback(async (sql) => {
        const { t, sessionId } = await seed(sql)
        liveHm = 104.5
        const r = await shiftEnd(t)
        expect(r.summary).toMatchObject({ hmStart: 100, hmEnd: 104.5, workSeconds: 14400 })
        const row = await rowOf(sql, sessionId)
        expect(row).toMatchObject({ endReason: 'shift_end', hmLogout: 104.5, hmLogoutSource: 'system' })
        expect(row?.logoutAt).toEqual(at('10:00'))
        expect(holds()).toMatchObject([{ unitId: DT, operatorId: null, sessionId: null }])
        expect(statusSets()).toMatchObject([
          { unitId: DT, status: 'standby', reasonCode: 'S07', source: 'tablet', actor: OPR },
        ])
        expect(simSent).toContainEqual({ cmd: 'tablet', unitId: DT, attached: false, hold: true })
        expect(destroy).toHaveBeenCalledTimes(1)
        expect(await openSessions(sql, { unitId: DT })).toEqual([])
        expect(operatorChanged()).toMatchObject([
          { unitId: DT, operatorId: null, operatorName: null, sessionId: null },
        ])
        // toast control room "DT-101 shift selesai, <nama>"
        const [op] = await sql<{ fullName: string }[]>`SELECT full_name FROM operator WHERE id = ${OPR}`
        expect(uiEvents.filter((e) => e.type === 'shift_ended').map((e) => e.data)).toEqual([
          { unitId: DT, operatorName: op?.fullName, at: at('10:00').toISOString() },
        ])
      })
    })

    it('unit breakdown terbuka: status_set tidak dipublish, hold tetap', async () => {
      await withRollback(async (sql) => {
        const { t } = await seed(sql)
        openBreakdown.mockResolvedValue(9)
        await shiftEnd(t)
        expect(statusSets()).toEqual([])
        expect(holds()).toHaveLength(1)
        expect(simSent).toEqual([{ cmd: 'tablet', unitId: DT, attached: false, hold: true }])
      })
    })

    it('panggilan kedua (sesi sudah tertutup): 401 TABLET_LOGIN_REQUIRED, tidak ada hold kedua', async () => {
      await withRollback(async (sql) => {
        const { t } = await seed(sql)
        await shiftEnd(t)
        published.length = 0
        simSent.length = 0
        await expect(shiftEnd(t)).rejects.toMatchObject({
          status: 401,
          code: 'TABLET_LOGIN_REQUIRED',
        })
        expect(published).toEqual([])
        expect(simSent).toEqual([])
      })
    })
  })

  describe('logout teknis', () => {
    it('tutup sesi reason logout tanpa HM, tahan unit, hancurkan cookie', async () => {
      await withRollback(async (sql) => {
        const { sessionId } = await seed(sql)
        await logout()
        const row = await rowOf(sql, sessionId)
        expect(row).toMatchObject({ endReason: 'logout', hmLogout: null, hmLogoutSource: null })
        expect(row?.logoutAt).toEqual(at('10:00'))
        expect(holds()).toHaveLength(1)
        expect(statusSets()).toMatchObject([{ status: 'standby', reasonCode: 'S07' }])
        expect(simSent).toContainEqual({ cmd: 'tablet', unitId: DT, attached: false, hold: true })
        expect(destroy).toHaveBeenCalledTimes(1)
        expect(operatorChanged()).toMatchObject([{ unitId: DT, operatorId: null }])
        expect(uiEvents.some((e) => e.type === 'shift_ended')).toBe(false)
      })
    })

    it('sesi sudah tertutup: tetap hancurkan cookie, tanpa hold', async () => {
      await withRollback(async (sql) => {
        await seed(sql)
        await sql`UPDATE operator_session SET logout_at = ${at('09:00')} WHERE unit_id = ${DT}`
        await logout()
        expect(holds()).toEqual([])
        expect(destroy).toHaveBeenCalledTimes(1)
      })
    })
  })
})

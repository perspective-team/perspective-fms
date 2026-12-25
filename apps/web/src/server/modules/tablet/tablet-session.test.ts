// Tes service tablet untuk sesi: tablet terakhir aktif, tutup sesi dengan ringkasan, tahan unit.
// Redis dan publish ops/sim di-mock; tutup sesi diuji ke DB lokal lewat withRollback (butuh `make infra && make seed`).

import { dbReady, withRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const store = new Map<string, string>()
const redisMock = {
  set: vi.fn(async (k: string, v: string) => {
    store.set(k, v)
    return 'OK'
  }),
  get: vi.fn(async (k: string) => store.get(k) ?? null),
  // jam simulasi (`siteNow()` membaca KEYS.simClock.simTime)
  hget: vi.fn(async () => simTime),
}
let simTime: string | null = null
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: unknown[] = []
const simSent: SimCommand[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: unknown) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async () => {}),
}))

const openBreakdown = vi.fn<(unitId: string) => Promise<number | null>>(async () => null)
vi.mock('@/server/modules/breakdowns/breakdowns.repository', async (orig) => ({
  ...(await orig<object>()),
  openBreakdownForUnit: (unitId: string) => openBreakdown(unitId),
}))

const { touchTablet, lastSeen, closeWithSummary } = await import('./tablet.service')
const { holdUnit } = await import('./tablet-hold')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const DT = 'DT-101'

beforeEach(() => {
  store.clear()
  simTime = null
  published.length = 0
  simSent.length = 0
  openBreakdown.mockReset()
  openBreakdown.mockResolvedValue(null)
})

describe('tablet terakhir aktif', () => {
  it('touchTablet menyimpan JSON jam dinding dan jam simulasi dengan TTL 86400 detik', async () => {
    simTime = '2020-03-02T08:00:00.000Z'
    const before = Date.now()
    await touchTablet(42)
    const after = Date.now()
    expect(redisMock.set).toHaveBeenCalledWith(KEYS.tabletSeen(42), expect.any(String), 'EX', 86400)
    const v = JSON.parse(store.get(KEYS.tabletSeen(42)) ?? '{}') as { wall: number; sim: number }
    expect(v.wall).toBeGreaterThanOrEqual(before)
    expect(v.wall).toBeLessThanOrEqual(after)
    expect(v.sim).toBe(Date.parse('2020-03-02T08:00:00.000Z'))
  })

  it('lastSeen mengembalikan wallMs dan sim (Date), null kalau belum ada, rusak, atau format lama', async () => {
    expect(await lastSeen(7)).toBeNull()
    store.set(KEYS.tabletSeen(7), JSON.stringify({ wall: 1_700_000_000_000, sim: 1_600_000_000_000 }))
    expect(await lastSeen(7)).toEqual({ wallMs: 1_700_000_000_000, sim: new Date(1_600_000_000_000) })
    store.set(KEYS.tabletSeen(7), '1700000000000') // format lama: angka polos
    expect(await lastSeen(7)).toBeNull()
    store.set(KEYS.tabletSeen(7), 'bukan angka')
    expect(await lastSeen(7)).toBeNull()
    store.set(KEYS.tabletSeen(7), JSON.stringify({ wall: 1 }))
    expect(await lastSeen(7)).toBeNull()
  })
})

describe('holdUnit', () => {
  it('tanpa breakdown: lepas operator dulu, baru Standby S07 (supaya masa parkir tanpa nama operator)', async () => {
    await holdUnit({ unitId: DT, actor: 'OPR-1001', at: at('10:00') })
    expect(published).toEqual([
      {
        type: 'operator_session',
        ts: at('10:00').toISOString(),
        actor: 'OPR-1001',
        unitId: DT,
        operatorId: null,
        sessionId: null,
        hold: true,
      },
      {
        type: 'status_set',
        ts: at('10:00').toISOString(),
        actor: 'OPR-1001',
        unitId: DT,
        status: 'standby',
        reasonCode: 'S07',
        source: 'tablet',
      },
    ])
    expect(simSent).toEqual([
      { cmd: 'tablet', unitId: DT, attached: false, hold: true },
      { cmd: 'set_status', unitId: DT, status: 'standby', reasonCode: 'S07' },
    ])
  })

  it('unit sedang breakdown: status tidak diubah, tetap ditahan', async () => {
    openBreakdown.mockResolvedValue(9)
    await holdUnit({ unitId: DT, actor: 'OPR-1001', at: at('10:00') })
    expect(published).toHaveLength(1)
    expect(published[0]).toMatchObject({ type: 'operator_session', unitId: DT, hold: true })
    expect(simSent).toEqual([{ cmd: 'tablet', unitId: DT, attached: false, hold: true }])
  })
})

describe.skipIf(skip)('closeWithSummary (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function openRow(sql: Parameters<Parameters<typeof withRollback>[0]>[0]) {
    await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
    await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login)
      VALUES (${DT}, 'OPR-1001', ${DAY}, 'DS', ${at('06:00')}, 100) RETURNING id`
    await sql`
      INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, source, shift_date, shift_code)
      VALUES (${DT}, 'operating', ${at('06:00')}, NULL, 'auto', ${DAY}, 'DS')`
    const [session] = await (await import('@fms/db')).openSessions(sql, { unitId: DT })
    if (!session || session.id !== row?.id) throw new Error('sesi uji tidak ditemukan')
    return session
  }

  it('sessionInfo.workStarted: true cuma kalau unit Operasi sejak login sesi ini', async () => {
    const { sessionInfo } = await import('./tablet.repository')
    await withRollback(async (sql) => {
      const session = await openRow(sql)
      const later = new Date(session.loginAt.getTime() + 60_000)
      await sql`UPDATE unit_state_log SET started_at = ${later} WHERE unit_id = ${DT}`
      expect((await sessionInfo(session.id, sql))?.workStarted).toBe(true)
      // Operasi di detik yang sama dengan login: sisa simulator, operator ini belum mulai kerja
      await sql`UPDATE unit_state_log SET started_at = ${session.loginAt} WHERE unit_id = ${DT}`
      expect((await sessionInfo(session.id, sql))?.workStarted).toBe(false)
      // P2H sudah terkirim: jam demo dijeda, Mulai kerja jatuh di detik login
      await sql`UPDATE operator_session SET p2h = '{}' WHERE id = ${session.id}`
      expect((await sessionInfo(session.id, sql))?.workStarted).toBe(true)
      // Operasi milik operator sebelumnya (mulai sebelum login) tidak dihitung
      await sql`UPDATE unit_state_log SET started_at = ${at('05:00')} WHERE unit_id = ${DT}`
      expect((await sessionInfo(session.id, sql))?.workStarted).toBe(false)
    })
  })

  it('replaced dengan tablet terakhir aktif lebih awal: workSeconds sampai terakhir aktif, KEYS.tabletSeen dibaca', async () => {
    await withRollback(async (sql) => {
      const session = await openRow(sql)
      // jam dinding jauh berbeda dari jam simulasi (Demo Panel): yang dipakai memotong harus jam simulasi
      store.set(KEYS.tabletSeen(session.id), JSON.stringify({ wall: Date.now(), sim: at('08:00').getTime() }))
      const r = await closeWithSummary(
        { session, at: at('10:00'), reason: 'replaced', hm: null, hmSource: null },
        sql,
      )
      expect(redisMock.get).toHaveBeenCalledWith(KEYS.tabletSeen(session.id))
      expect(r.closed).toBe(true)
      expect(r.summary.workSeconds).toBe(7200)
      expect(r.summary.hmStart).toBe(100)
    })
  })

  it('shift_end mengabaikan terakhir aktif', async () => {
    await withRollback(async (sql) => {
      const session = await openRow(sql)
      store.set(KEYS.tabletSeen(session.id), JSON.stringify({ wall: Date.now(), sim: at('08:00').getTime() }))
      const r = await closeWithSummary(
        { session, at: at('10:00'), reason: 'shift_end', hm: 104.5, hmSource: 'operator' },
        sql,
      )
      expect(r.summary.workSeconds).toBe(14400)
      expect(r.summary.hmEnd).toBe(104.5)
    })
  })
})

// Ganti status, operator, dan HM dari Site Monitor: aturan penolakan dan kejadian yang dikirim ke worker/tablet.
// DB lokal lewat withRollback.
import { type Db, unitMaxHm } from '@fms/db'
import { asRootDb, dbReady, withRollback } from '@fms/db/test-db'
import type { UnitLive } from '@fms/shared'
import { KEYS } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const NOW = new Date('2020-03-02T05:00:00.000Z')
const store = new Map<string, string>()
vi.mock('@/server/redis', () => ({
  redis: () => ({
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    del: async (k: string) => void store.delete(k),
    hget: async () => NOW.toISOString(),
  }),
}))
const ops = vi.fn(async (_e: Record<string, unknown>) => {})
vi.mock('@/server/ops', () => ({
  publishOps: (e: Record<string, unknown>) => ops(e),
  sendSim: vi.fn(async () => {}),
  publishUi: vi.fn(async () => {}),
}))
const chat = vi.fn(async (..._a: unknown[]) => {})
vi.mock('../chat/chat.service', () => ({ sendFromDispatcher: (...a: unknown[]) => chat(...a) }))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { setHm, setOperator, setStatus } = await import('./unit-control.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const DT = 'DT-103'
const live = (u: Partial<UnitLive>) => store.set(KEYS.liveUnit(DT), JSON.stringify({ id: DT, ...u }))

describe.skipIf(skip)('ubah unit dari control room (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })
  beforeEach(() => {
    store.clear()
    ops.mockClear()
    chat.mockClear()
  })

  const run = (tablet: boolean, fn: (sql: Db, operators: string[]) => Promise<void>) =>
    withRollback(async (sql) => {
      current = asRootDb(sql)
      await sql`DELETE FROM breakdown WHERE unit_id = ${DT} AND status <> 'resolved'`
      await sql`UPDATE operator_session SET logout_at = login_at WHERE logout_at IS NULL`
      await sql`UPDATE unit SET devices = ${sql.json(tablet ? { tablet: 'TAB-1' } : {})} WHERE id = ${DT}`
      const rows = await sql<{ id: string }[]>`SELECT id FROM operator WHERE is_active ORDER BY id LIMIT 2`
      await fn(
        sql,
        rows.map((r) => r.id),
      )
    })
  const session = async (sql: Db, operatorId: string, source: 'tablet' | 'sim') => {
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, source)
      VALUES (${DT}, ${operatorId}, '2020-03-02', 'DS', ${NOW}, ${source}) RETURNING id`
    return Number(r?.id)
  }

  it('Standby: langsung dikirim ke worker, tercatat, operator diberi tahu; alasan salah kategori ditolak', async () => {
    await run(false, async (sql) => {
      live({ st: 'operating', loggedIn: true })
      await expect(setStatus(DT, { status: 'delay', reasonCode: 'S06' }, 'dispatcher')).rejects.toMatchObject(
        {
          status: 400,
        },
      )
      await setStatus(DT, { status: 'standby', reasonCode: 'S06' }, 'dispatcher')
      expect(ops).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'status_set',
          unitId: DT,
          status: 'standby',
          reasonCode: 'S06',
          source: 'dispatcher',
        }),
      )
      expect(chat).toHaveBeenCalledOnce()
      const [a] =
        await sql`SELECT data FROM audit_log WHERE action = 'unit_status_set' AND entity_id = ${DT} ORDER BY id DESC LIMIT 1`
      expect(a?.data).toMatchObject({
        from: { status: 'operating' },
        to: { status: 'standby', reasonCode: 'S06' },
      })
    })
  })

  it('Operasi ditolak selama breakdown terbuka, tanpa operator di tablet, atau P2H belum disetujui', async () => {
    await run(true, async (sql, [op = '']) => {
      const go = () => setStatus(DT, { status: 'operating', note: 'sudah siap' }, 'dispatcher')
      live({ st: 'standby', rs: 'S06' })
      await expect(go()).rejects.toMatchObject({ status: 409 })
      const id = await session(sql, op, 'tablet')
      await expect(go()).rejects.toThrow(/belum mengirim P2H/)
      await sql`UPDATE operator_session SET p2h = '{}' WHERE id = ${id}`
      await sql`INSERT INTO p2h_submission (session_id, status, operator_name, form, submitted_at)
                VALUES (${id}, 'pending', 'Uji', '{"items": []}', ${NOW})`
      await expect(go()).rejects.toThrow(/belum disetujui/)
      await sql`
        INSERT INTO breakdown (unit_id, category_code, source, status, reported_at)
        VALUES (${DT}, 'B01', 'dispatcher', 'reported', ${NOW})`
      await expect(go()).rejects.toThrow(/breakdown/)
      expect(ops).not.toHaveBeenCalled()
    })
  })

  it('ganti operator di unit bertablet: sesi lama ditutup, unit menunggu operator pilihan login', async () => {
    await run(true, async (sql, [a = '', b = '']) => {
      const id = await session(sql, a, 'tablet')
      await expect(setOperator(DT, { operatorId: a, reason: 'tukar' }, 'dispatcher')).rejects.toMatchObject({
        status: 409,
      })
      expect(await setOperator(DT, { operatorId: b, reason: 'tukar shift' }, 'dispatcher')).toEqual({
        waitingLogin: true,
      })
      const [s] = await sql`SELECT logout_at, end_reason FROM operator_session WHERE id = ${id}`
      expect(s).toMatchObject({ endReason: 'replaced', logoutAt: NOW })
      expect(store.get(KEYS.tabletExpected(DT))).toBe(b)
    })
  })

  it('unit simulasi: operator langsung berganti; tanpa tablet dan tanpa simulasi ditolak', async () => {
    await run(false, async (sql, [a = '', b = '']) => {
      const swap = () => setOperator(DT, { operatorId: b, reason: 'tukar shift' }, 'dispatcher')
      await expect(swap()).rejects.toMatchObject({ status: 409 })
      await session(sql, a, 'sim')
      // sedang bekerja di unit lain (tablet maupun operator tiruan): tidak dipindah
      const elsewhere = await session(sql, b, 'sim')
      await sql`UPDATE operator_session SET unit_id = 'DT-104' WHERE id = ${elsewhere}`
      await expect(swap()).rejects.toThrow(/DT-104/)
      await sql`UPDATE operator_session SET source = 'tablet' WHERE id = ${elsewhere}`
      await expect(swap()).rejects.toThrow(/DT-104/)
      await sql`UPDATE operator_session SET logout_at = login_at WHERE id = ${elsewhere}`
      expect(await swap()).toEqual({ waitingLogin: false })
      expect(ops).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'sim_operator_session', operatorId: b, action: 'login' }),
      )
    })
  })

  it('HM: selisih ditambahkan ke unit; tanpa HM live ditolak', async () => {
    await run(false, async (sql) => {
      const set = (hm: number) => setHm(DT, { hm, reason: 'cek panel' }, 'dispatcher')
      await expect(set(120)).rejects.toMatchObject({ status: 409 })
      live({ hm: 100.4 })
      await set(120)
      const [u] = await sql`SELECT hm_offset::float8 AS o FROM unit WHERE id = ${DT}`
      expect(u).toEqual({ o: 19.6 })
      expect(ops).toHaveBeenCalledWith(expect.objectContaining({ type: 'units_changed', unitId: DT }))
    })
  })

  it('HM turun: HM awal operator yang sedang login ikut turun, HM sesi lama tidak lagi jadi batas', async () => {
    await run(true, async (sql, [a = '', b = '']) => {
      // sesi lokal bertanggal 2026, sesudah jam tes ini: dimundurkan supaya terhitung sesi lama
      await sql`UPDATE operator_session SET login_at = '2019-01-01', logout_at = '2019-01-02' WHERE unit_id = ${DT}`
      const old = await session(sql, a, 'tablet')
      await sql`UPDATE operator_session SET logout_at = login_at - interval '1 hour', hm_logout = 5298 WHERE id = ${old}`
      const id = await session(sql, b, 'tablet')
      await sql`UPDATE operator_session SET hm_login = 5298 WHERE id = ${id}`
      live({ hm: 5300 })
      await setHm(DT, { hm: 5100, reason: 'cek panel' }, 'dispatcher')
      const [s] = await sql`SELECT hm_login::float8 AS hm FROM operator_session WHERE id = ${id}`
      expect(s).toEqual({ hm: 5098 })
      expect(await unitMaxHm(sql, { unitId: DT, excludeSessionId: id })).toBe(5100)
    })
  })
})

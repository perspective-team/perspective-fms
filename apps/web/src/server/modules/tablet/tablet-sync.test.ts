// Tes kiriman tertunda tablet (POST /api/tablet/sync). Redis, ops/sim, dan cookie di-mock; sisanya ke DB lokal lewat
// withRollback (butuh `make infra && make seed`).
import type { Db } from '@fms/db'
import { asRootDb, dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let simTime: string | null = null
let redisStatus = 'ready'
const pipeline = { publish: () => pipeline, exec: async () => [] }
vi.mock('@/server/redis', () => ({
  redis: () => ({
    status: redisStatus,
    set: async () => 'OK',
    get: async () => null,
    hget: async () => simTime,
    pipeline: () => pipeline,
  }),
}))

const published: Record<string, unknown>[] = []
let opsDown = false
vi.mock('@/server/ops', () => ({
  publishOps: async (ev: Record<string, unknown>) => {
    if (opsDown) throw new Error('redis mati')
    published.push(ev)
  },
  sendSim: async () => {},
  publishUi: async () => {},
}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const cookie = {
  destroy: () => {},
  save: async () => {},
  renewedAt: 0,
  siteId: 'bka',
  unitId: 'DT-101',
  operatorId: 'OPR-1001',
  sessionId: 0,
}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))

const { cookieOwner, sync, setStatusOnce, reportBreakdownOnce } = await import('./tablet-sync')
const { syncItemSchema } = await import('./tablet.schema')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const DT = 'DT-101'
const OPR = 'OPR-1001'

const ofType = (type: string) => published.filter((e) => e.type === type)

beforeEach(() => {
  simTime = at('05:00').toISOString()
  published.length = 0
  opsDown = false
  redisStatus = 'ready'
  cookie.siteId = 'bka'
})

describe.skipIf(skip)('kiriman tertunda tablet (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  /** Shift DS 2020-03-02 (22.00 UTC sampai 10.00 UTC), login 00.00, unit Operasi sejak 00.30. */
  const run = (fn: (sql: Db, id: number) => Promise<void>) =>
    withRollback(async (tx) => {
      const sql = asRootDb(tx)
      current = sql
      await sql`DELETE FROM operator_session WHERE unit_id = ${DT}`
      await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
      await sql`DELETE FROM alert WHERE ref_table = 'breakdown'`
      await sql`DELETE FROM breakdown WHERE unit_id = ${DT}`
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login, p2h)
        VALUES (${DT}, ${OPR}, ${DAY}, 'DS', ${at('00:00')}, 100, '{}') RETURNING id`
      await log(sql, '00:30', 'operating', null, 'auto')
      cookie.sessionId = row?.id ?? 0
      await fn(sql, cookie.sessionId)
    })
  const log = async (sql: Db, hhmm: string, status: string, reason: string | null, source: string) => {
    await sql`UPDATE unit_state_log SET ended_at = ${at(hhmm)} WHERE unit_id = ${DT} AND ended_at IS NULL`
    await sql`
      INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, source, shift_date, shift_code)
      VALUES (${DT}, ${status}, ${reason}, ${at(hhmm)}, ${source}, ${DAY}, 'DS')`
  }

  let n = 0
  const item = (hhmm: string, kind: string, payload: object) => {
    n += 1
    return {
      clientId: `item-${String(n).padStart(6, '0')}`,
      sessionId: cookie.sessionId,
      unitId: DT,
      at: at(hhmm).toISOString(),
      kind,
      payload,
    }
  }
  const standby = (hhmm: string, reasonCode = 'S01') =>
    item(hhmm, 'status', { status: 'standby', reasonCode })
  const breakdown = (hhmm: string) => item(hhmm, 'breakdown', { categoryCode: 'B01' })
  const message = (hhmm: string) => item(hhmm, 'message', { body: 'Antri lama', quickCode: 'Q02' })
  const send = async (...items: ({ clientId: string } & Record<string, unknown>)[]) => {
    const { results } = await sync(await cookieOwner(), items)
    return items.map((i) => {
      const r = results.find((x) => x.clientId === i.clientId)
      return r ? [r.outcome, r.code] : null
    })
  }
  const count = async (sql: Db, table: 'breakdown' | 'message', col: 'unit_id' | 'sender_unit_id') => {
    const [r] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ${sql(table)} WHERE ${sql(col)} = ${DT} AND ${
        table === 'message' ? sql`created_at < '2020-04-01'` : sql`true`
      }`
    return r?.n
  }

  it('status, breakdown, dan pesan berlaku dengan jam operator menekan tombol, dan ditandai kiriman tertunda', () =>
    run(async (sql) => {
      expect(await send(message('02:00'), standby('03:00'), breakdown('04:00'))).toEqual([
        ['applied', null],
        ['recorded', 'SUPERSEDED'],
        ['applied', null],
      ])
      const [b] = await sql<{ reportedAt: Date; operatorId: string }[]>`
        SELECT reported_at, operator_id FROM breakdown WHERE unit_id = ${DT}`
      expect(b).toEqual({ reportedAt: at('04:00'), operatorId: OPR })
      const [m] = await sql<{ createdAt: Date }[]>`
        SELECT created_at FROM message WHERE sender_unit_id = ${DT} AND created_at < '2020-04-01'`
      expect(m?.createdAt).toEqual(at('02:00'))
      expect(ofType('status_set')).toEqual([])
    }))

  it('cuma status terbaru yang berlaku, status lama jadi catatan yang tidak perlu ditampilkan', () =>
    run(async (sql) => {
      const items = [standby('02:00'), standby('03:00', 'S02')]
      expect(await send(...items)).toEqual([
        ['recorded', 'SUPERSEDED'],
        ['applied', null],
      ])
      expect(ofType('status_set')).toMatchObject([
        { reasonCode: 'S02', ts: at('03:00').toISOString(), queued: true },
      ])
      // yang lebih lama datang belakangan (kiriman sebelumnya gagal): tetap tidak menimpa
      expect(await send(standby('02:30'))).toEqual([['recorded', 'SUPERSEDED']])
      expect(ofType('status_set')).toHaveLength(1)
      const rows = await sql`SELECT 1 FROM tablet_sync WHERE session_id = ${cookie.sessionId}`
      expect(rows).toHaveLength(3)
    }))

  it('kirim ulang membalas hasil yang tersimpan tanpa dijalankan lagi', () =>
    run(async (sql) => {
      const items = [message('02:00'), breakdown('04:00')]
      const first = await send(...items)
      expect(await send(...items)).toEqual(first)
      expect(await count(sql, 'breakdown', 'unit_id')).toBe(1)
      expect(await count(sql, 'message', 'sender_unit_id')).toBe(1)
      expect(ofType('breakdown_reported')).toHaveLength(1)
    }))

  it('kiriman langsung yang balasannya hilang lalu masuk antrean dengan client id sama: tidak kembar', () =>
    run(async (sql) => {
      const t = { siteId: 'bka', unitId: DT, operatorId: OPR, sessionId: cookie.sessionId }
      const s = standby('05:00')
      const b = breakdown('05:00')
      await setStatusOnce(t, { status: 'standby', reasonCode: 'S01', clientId: s.clientId })
      await reportBreakdownOnce(t, { categoryCode: 'B01', clientId: b.clientId })
      expect(await send(s, b)).toEqual([
        ['applied', null],
        ['applied', null],
      ])
      expect(ofType('status_set')).toHaveLength(1)
      expect(await count(sql, 'breakdown', 'unit_id')).toBe(1)
      // kirim ulang lewat jalur langsung juga tidak membuat yang kedua
      await reportBreakdownOnce(t, { categoryCode: 'B01', clientId: b.clientId })
      expect(ofType('breakdown_reported')).toHaveLength(1)
    }))

  it('server terganggu di tengah: tidak ada hasil, dikirim ulang, breakdown tetap satu dan sampai ke worker', () =>
    run(async (sql) => {
      const items = [standby('03:00'), breakdown('04:00')]
      opsDown = true
      expect(await send(...items)).toEqual([null, null])
      opsDown = false
      expect(await send(...items)).toEqual([
        ['recorded', 'SUPERSEDED'],
        ['applied', null],
      ])
      expect(await count(sql, 'breakdown', 'unit_id')).toBe(1)
      expect(ofType('breakdown_reported')).toHaveLength(1)
    }))

  it('kiriman langsung yang sebenarnya sudah berlaku, lalu dikirim ulang dengan jam tekan: berlaku, bukan ditolak', () =>
    run(async (sql) => {
      // balasannya hilang dan hasilnya tidak sempat tersimpan: yang ada cuma baris dengan jam server
      await log(sql, '03:01', 'standby', 'S01', 'tablet')
      expect(await send(standby('03:00'))).toEqual([['applied', null]])
      await sql`
        INSERT INTO breakdown (unit_id, operator_id, category_code, source, status, reported_at)
        VALUES (${DT}, ${OPR}, 'B01', 'tablet', 'reported', ${at('04:01')})`
      expect(await send(breakdown('04:00'))).toEqual([['applied', null]])
      expect(await count(sql, 'breakdown', 'unit_id')).toBe(1)
      // event yang hilang waktu itu ditegaskan lagi
      expect(ofType('breakdown_reported')).toHaveLength(1)
    }))

  it('Redis putus: ditolak sementara sebelum ada yang tersimpan, tablet menyimpan antreannya', () =>
    run(async (sql, id) => {
      redisStatus = 'reconnecting'
      await expect(send(standby('03:00'))).rejects.toMatchObject({ status: 503 })
      expect(await sql`SELECT 1 FROM tablet_sync WHERE session_id = ${id}`).toHaveLength(0)
    }))

  it('status atau breakdown dari control room yang lebih baru tetap di atas', () =>
    run(async (sql) => {
      await log(sql, '04:00', 'standby', 'S02', 'dispatcher')
      expect(await send(standby('03:00'))).toEqual([['recorded', 'NEWER_STATUS']])
      expect(await send(breakdown('03:30'))).toEqual([['recorded', 'NEWER_STATUS']])
      expect(await send(standby('04:30'))).toEqual([['applied', null]])
      expect(ofType('breakdown_reported')).toEqual([])
    }))

  it('breakdown yang sudah dilaporkan dan diselesaikan control room sesudahnya tidak dibuka lagi', () =>
    run(async (sql) => {
      await sql`
        INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at)
        VALUES (${DT}, 'B01', 'dispatcher', 'resolved', ${at('02:00')}, ${at('04:00')})`
      expect(await send(breakdown('03:00'), standby('03:30'))).toEqual([
        ['recorded', 'NEWER_STATUS'],
        ['recorded', 'NEWER_STATUS'],
      ])
    }))

  it('potongan ganti aktivitas dan offline sesudahnya bukan perubahan status', () =>
    run(async (sql) => {
      await log(sql, '01:00', 'standby', 'S02', 'dispatcher')
      await log(sql, '03:30', 'offline', null, 'auto')
      await log(sql, '04:00', 'standby', 'S02', 'dispatcher')
      expect(await send(standby('03:00'))).toEqual([['applied', null]])
    }))

  it('shift yang sudah ditutup tidak berubah, pesan tetap sampai', () =>
    run(async (sql) => {
      await sql`INSERT INTO shift_close (shift_date, shift_code, closed_by, closed_at)
                VALUES (${DAY}, 'DS', 'admin', ${at('04:30')})`
      expect(await send(standby('03:00'), breakdown('03:10'), message('03:20'))).toEqual([
        ['recorded', 'SHIFT_CLOSED'],
        ['recorded', 'SHIFT_CLOSED'],
        ['applied', null],
      ])
      expect(published).toEqual([])
    }))

  it('sesi sudah ditutup: cuma catatan atas nama operator asli, tidak ada yang berlaku', () =>
    run(async (sql, id) => {
      await sql`UPDATE operator_session SET logout_at = ${at('04:00')} WHERE id = ${id}`
      expect(await send(standby('03:00'), breakdown('03:10'), message('03:20'))).toEqual([
        ['recorded', 'SESSION_CLOSED'],
        ['recorded', 'SESSION_CLOSED'],
        ['recorded', 'SESSION_CLOSED'],
      ])
      expect(published).toEqual([])
      expect(await count(sql, 'breakdown', 'unit_id')).toBe(0)
      expect(await count(sql, 'message', 'sender_unit_id')).toBe(0)
      const [r] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM tablet_sync y JOIN operator_session s ON s.id = y.session_id
        WHERE s.operator_id = ${OPR} AND y.session_id = ${id}`
      expect(r?.n).toBe(3)
    }))

  it('login lewat batas umurnya: sesi masih terbuka di DB, kiriman tetap diterima sebagai catatan', () =>
    run(async () => {
      simTime = '2020-03-04T00:00:00.000Z'
      expect(await send(breakdown('03:00'))).toEqual([['recorded', 'SESSION_CLOSED']])
    }))

  it('kiriman sesi atau unit lain ditolak, cookie site lain ditolak seluruhnya', () =>
    run(async (sql) => {
      expect(await send({ ...standby('03:00'), sessionId: cookie.sessionId + 1 })).toEqual([
        ['rejected', 'SESSION_MISMATCH'],
      ])
      expect(await send({ ...standby('03:00'), unitId: 'DT-102' })).toEqual([
        ['rejected', 'SESSION_MISMATCH'],
      ])
      expect(await sql`SELECT 1 FROM tablet_sync WHERE session_id = ${cookie.sessionId}`).toHaveLength(0)
      cookie.siteId = 'wbn'
      await expect(cookieOwner()).rejects.toMatchObject({ status: 401 })
    }))

  it('breakdown yang cuma jadi catatan: control room dapat satu alert, kecuali sudah tahu', () =>
    run(async (sql, id) => {
      await log(sql, '04:00', 'standby', 'S02', 'dispatcher')
      const late = breakdown('03:30')
      expect(await send(late)).toEqual([['recorded', 'NEWER_STATUS']])
      expect(await send(late)).toEqual([['recorded', 'NEWER_STATUS']])
      await sql`UPDATE operator_session SET logout_at = ${at('04:30')} WHERE id = ${id}`
      expect(await send(breakdown('04:10'))).toEqual([['recorded', 'SESSION_CLOSED']])
      const alerts = () => sql<{ title: string; createdAt: Date; severity: string }[]>`
        SELECT title, created_at, severity FROM alert WHERE unit_id = ${DT} AND type = 'breakdown' AND created_at = ${at('05:00')}`
      expect(await alerts()).toHaveLength(2)
      expect((await alerts())[0]?.title).toMatch(/^DT-101 laporan breakdown telat: /)
      // control room sudah punya breakdown unit ini
      await sql`INSERT INTO breakdown (unit_id, category_code, source, reported_at)
                VALUES (${DT}, 'B01', 'dispatcher', ${at('04:20')})`
      expect(await send(breakdown('04:12'))).toEqual([['recorded', 'SESSION_CLOSED']])
      expect(await alerts()).toHaveLength(2)
    }))

  it('jam tablet yang meleset dibatasi antara login dan sekarang', () =>
    run(async (sql) => {
      const early = { ...message('00:00'), at: '2019-01-01T00:00:00.000Z' }
      const late = { ...message('00:00'), at: '2030-01-01T00:00:00.000Z' }
      await send(early, late)
      const rows = await sql<{ at: Date }[]>`
        SELECT at FROM tablet_sync WHERE session_id = ${cookie.sessionId} ORDER BY at`
      expect(rows.map((r) => r.at)).toEqual([at('00:00'), at('05:00')])
    }))

  it('ditolak dengan alasan: kiriman rusak, status saat breakdown, mulai kerja pertama', () =>
    run(async (sql) => {
      expect(await send({ ...standby('03:00'), payload: { status: 'breakdown', reasonCode: null } })).toEqual(
        [['rejected', 'INVALID']],
      )
      await sql`INSERT INTO breakdown (unit_id, category_code, source, reported_at)
                VALUES (${DT}, 'B01', 'dispatcher', ${at('01:00')})`
      expect(await send(standby('03:00'))).toEqual([['rejected', 'CONFLICT']])
      await sql`DELETE FROM breakdown WHERE unit_id = ${DT}`
      await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
      expect(await send(item('03:00', 'status', { status: 'operating', reasonCode: null }))).toEqual([
        ['rejected', 'WORK_NOT_STARTED'],
      ])
    }))

  it('pesan ketikan bebas tidak diterima dari antrean', () => {
    expect(
      syncItemSchema.safeParse(item('03:00', 'message', { body: 'halo', quickCode: null })).success,
    ).toBe(false)
  })
})

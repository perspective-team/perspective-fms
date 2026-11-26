// Tes log aktivitas: gabungan audit_log + operator_session, filter, cari, batas baris, ringkasan, dan login gagal
// tercatat. DB lokal lewat withRollback (butuh `make migrate && make seed`); Redis dimatikan (rate limit dilewati).
import type { Db, DbTx } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return new Proxy(current, {
      get: (t, k, r) =>
        k === 'begin'
          ? (fn: (tx: Db) => Promise<unknown>) => (t as unknown as DbTx).savepoint(fn as never)
          : Reflect.get(t, k, r),
    })
  },
}))
vi.mock('@/server/redis-ready', () => ({ readyRedis: () => null }))

const service = await import('./activity.service')
const auth = await import('../auth/auth.service')
const { activityQuery } = await import('./activity.schema')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Hari jauh di depan supaya cuma baris tes yang masuk periode "Hari ini".
const NOW = new Date('2030-01-15T06:00:00Z')
const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000)

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    current = sql
    try {
      return await fn(sql)
    } finally {
      current = null
    }
  })
}

async function seed(sql: Db) {
  const [u] = await sql<{ id: string }[]>`SELECT id FROM unit ORDER BY id LIMIT 1`
  const [o] = await sql<{ id: string }[]>`SELECT id FROM operator ORDER BY id LIMIT 1`
  if (!u || !o) throw new Error('butuh seed unit dan operator (make seed)')
  await sql`
    INSERT INTO audit_log (ts, actor, action, entity, entity_id, data) VALUES
      (${at(1)}, 'admin', 'login', 'app_user', 'admin', ${sql.json({ ip: '10.1.2.3', ua: 'Mozilla/5.0 Chrome/131.0' })}),
      (${at(2)}, 'admin', 'fleet_update', 'fleet', 'F2', ${sql.json({ name: 'Fleet 100%' })}),
      (${at(3)}, NULL, 'login_failed', 'app_user', NULL, ${sql.json({ ip: '10.9.9.9', username: 'tamu', reason: 'unknown_user' })}),
      (${at(4)}, 'dispatcher', 'logout', 'app_user', 'dispatcher', ${sql.json({ ip: 'direct' })})`
  await sql`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout)
    VALUES (${u.id}, ${o.id}, '2030-01-15', 'DS', ${at(5)}, ${at(0.5)}, 100.5, 108)`
  return { unitId: u.id, operatorId: o.id }
}

const query = (q: Record<string, unknown> = {}) => activityQuery.parse({ period: 'today', ...q })

describe.skipIf(skip)('log aktivitas', () => {
  it('menggabungkan login, perubahan data, login gagal, dan tablet, terbaru dulu', () =>
    open(async (sql) => {
      const { unitId, operatorId } = await seed(sql)
      const d = await service.activity(query(), NOW)
      expect(d.items.map((i) => i.kind)).toEqual([
        'tablet_out',
        'login',
        'change',
        'login_failed',
        'logout',
        'tablet_in',
      ])
      expect(d.total).toBe(6)
      const [tablet, login] = d.items
      expect(login?.actor).toMatchObject({ id: 'admin', role: 'admin' })
      expect(login?.ip).toBe('10.1.2.3')
      expect(login?.ua).toContain('Chrome')
      expect(tablet).toMatchObject({ action: 'tablet_logout', entityId: unitId })
      expect(tablet?.actor).toMatchObject({ id: operatorId, role: 'operator' })
      expect(tablet?.data).toMatchObject({ shift: 'DS', hm: 108 })
      expect(d.summary).toEqual({ logins: 1, failed: 1, users: 1, changes: 1, tablet: 1 })
      expect(d.users.some((u) => u.id === 'admin')).toBe(true)
    }))

  it('filter jenis, pengguna, cari (% bukan wildcard), dan batas baris', () =>
    open(async (sql) => {
      await seed(sql)
      const kinds = async (q: Record<string, unknown>) =>
        (await service.activity(query(q), NOW)).items.map((i) => i.kind)
      expect(await kinds({ kind: 'auth' })).toEqual(['login', 'logout'])
      expect(await kinds({ kind: 'failed' })).toEqual(['login_failed'])
      expect(await kinds({ kind: 'change' })).toEqual(['change'])
      expect(await kinds({ kind: 'tablet' })).toEqual(['tablet_out', 'tablet_in'])
      expect(await kinds({ user: 'admin' })).toEqual(['login', 'change'])
      expect(await kinds({ q: '10.9.9' })).toEqual(['login_failed'])
      expect(await kinds({ q: 'tamu' })).toEqual(['login_failed'])
      expect(await kinds({ q: 'F2' })).toEqual(['change'])
      expect(await kinds({ q: '%' })).toEqual([])
      const limited = await service.activity(query({ limit: 2 }), NOW)
      expect(limited.items).toHaveLength(2)
      expect(limited.total).toBe(6)
      // ringkasan tetap seluruh periode walau difilter
      expect((await service.activity(query({ kind: 'failed' }), NOW)).summary.logins).toBe(1)
    }))

  it('periode kosong: tanpa baris, ringkasan nol', () =>
    open(async () => {
      const d = await service.activity(query(), new Date('2031-06-01T06:00:00Z'))
      expect(d.items).toEqual([])
      expect(d.total).toBe(0)
      expect(d.summary).toEqual({ logins: 0, failed: 0, users: 0, changes: 0, tablet: 0 })
    }))

  it('login gagal tercatat dengan alasan, IP, dan browser; login berhasil menyimpan browser', () =>
    open(async (sql) => {
      const name = `zz-tes-${Date.now()}`
      await expect(
        auth.login({ username: name, password: 'salah' }, '10.7.7.7', 'curl/8'),
      ).rejects.toMatchObject({
        status: 401,
      })
      const [row] = await sql<{ actor: string | null; data: Record<string, unknown> }[]>`
        SELECT actor, data FROM audit_log WHERE action = 'login_failed' AND data->>'username' = ${name}`
      expect(row).toMatchObject({
        actor: null,
        data: { reason: 'unknown_user', ip: '10.7.7.7', ua: 'curl/8' },
      })

      await expect(auth.login({ username: 'admin', password: 'salah' }, '10.7.7.8')).rejects.toMatchObject({
        status: 401,
      })
      const [wrong] = await sql<{ actor: string | null; data: Record<string, unknown> }[]>`
        SELECT actor, data FROM audit_log WHERE action = 'login_failed' AND data->>'ip' = '10.7.7.8'`
      expect(wrong).toMatchObject({ actor: 'admin', data: { reason: 'wrong_password' } })

      const d = await service.activity(query({ kind: 'failed', q: name }))
      expect(d.items).toHaveLength(1)
      expect(d.items[0]).toMatchObject({ kind: 'login_failed', actor: null, ip: '10.7.7.7' })
    }))
})

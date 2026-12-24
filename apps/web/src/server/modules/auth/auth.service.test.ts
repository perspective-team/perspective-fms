// Login lewat core: password dan log di core, role dan status dari view site aktif. DB lokal lewat withCoreRollback
// (butuh `make site-add SITE=bka`), akun dibuat di dalam transaksi tes; Redis di-mock.
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import bcrypt from 'bcryptjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('@/server/core-db', () => import('@/server/test-db-mock'))
const coreRedis = {
  incr: vi.fn(async (_key: string) => 1),
  expire: vi.fn(async () => 1),
  del: vi.fn(async (_key: string) => 1),
}
// cuma coreRedis: batas percobaan satu untuk semua site
vi.mock('@/server/redis', () => ({ coreRedis: () => coreRedis }))

const { login, recordLogout } = await import('./auth.service')
const { findUserById } = await import('./auth.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const PASSWORD = 'tes-login-core'
const HASH = bcrypt.hashSync(PASSWORD, 4)

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withCoreRollback(async (sql) => {
    await sql`INSERT INTO core.site (id, name, redis_db, sort, is_active) VALUES ('teslain', 'Site lain', 15, 99, true)`
    await sql`
      INSERT INTO core.account (id, full_name, password_hash, is_active, global_role) VALUES
        ('tes.safety', 'Tes Safety', ${HASH}, true, NULL),
        ('tes.pusat', 'Tes Pusat', ${HASH}, true, 'admin_pusat'),
        ('tes.nonaktif', 'Tes Nonaktif', ${HASH}, false, NULL),
        ('tes.dicabut', 'Tes Dicabut', ${HASH}, true, NULL),
        ('tes.sitelain', 'Tes Site Lain', ${HASH}, true, NULL)`
    // admin dulu baru safety: kunci FK ke role urut id seperti lockRoles, supaya tes paralel tidak deadlock
    await sql`
      INSERT INTO core.account_site (account_id, site_id, role_id, is_active) VALUES
        ('tes.safety', 'teslain', 'admin', true),
        ('tes.sitelain', 'teslain', 'admin', true),
        ('tes.safety', 'bka', 'safety', true),
        ('tes.nonaktif', 'bka', 'safety', true),
        ('tes.dicabut', 'bka', 'safety', false)`
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

type AuditRow = {
  siteId: string | null
  actor: string | null
  action: string
  entity: string | null
  entityId: string | null
  data: Record<string, unknown>
}

const lastAudit = async (sql: Db): Promise<AuditRow | undefined> => {
  const [r] = await sql<AuditRow[]>`
    SELECT site_id, actor, action, entity, entity_id, data FROM core.audit_log ORDER BY id DESC LIMIT 1`
  return r
}

describe.skipIf(skip)('login lewat core (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it('login benar: role dari site aktif, tercatat di core.audit_log dengan site_id null', () =>
    open(async (sql) => {
      expect(await login({ username: 'Tes.Safety', password: PASSWORD }, '10.0.0.1', 'UA')).toEqual({
        id: 'tes.safety',
        fullName: 'Tes Safety',
        role: 'safety',
      })
      expect(await lastAudit(sql)).toEqual({
        siteId: null,
        actor: 'tes.safety',
        action: 'login',
        entity: 'app_user',
        entityId: 'tes.safety',
        data: { ip: '10.0.0.1', ua: 'UA' },
      })
    }))

  it('pembatas login memakai coreRedis', () =>
    open(async (sql) => {
      coreRedis.incr.mockClear()
      coreRedis.del.mockClear()
      await login({ username: 'tes.safety', password: PASSWORD }, '10.0.0.1')
      const keys = ['rl:login:tes.safety', 'rl:login:tes.safety:10.0.0.1']
      expect(coreRedis.incr.mock.calls.flat()).toEqual(keys)
      expect(coreRedis.del.mock.calls.flat().sort()).toEqual(keys)
      coreRedis.incr.mockResolvedValueOnce(21)
      await expect(login({ username: 'tes.safety', password: PASSWORD }, '10.0.0.1')).rejects.toMatchObject({
        status: 429,
      })
      expect(await lastAudit(sql)).toMatchObject({ data: { reason: 'rate_limited' } })
    }))

  it('admin_pusat tanpa baris site bisa login, role admin_pusat', () =>
    open(async () => {
      expect(await login({ username: 'tes.pusat', password: PASSWORD }, '10.0.0.1')).toMatchObject({
        role: 'admin_pusat',
      })
    }))

  it.each([
    ['password salah', 'tes.safety', 'salah', 'wrong_password', 'tes.safety'],
    ['akun tidak ada', 'tes.tidakada', PASSWORD, 'unknown_user', null],
    // password hash dummy: akun yang tidak ada tetap tidak boleh lolos
    ['akun tidak ada, password dummy', 'tes.tidakada', 'tidak-dipakai', 'unknown_user', null],
    ['akun nonaktif', 'tes.nonaktif', PASSWORD, 'inactive', 'tes.nonaktif'],
    ['akses site dicabut', 'tes.dicabut', PASSWORD, 'inactive', 'tes.dicabut'],
    ['akun tanpa akses ke site ini', 'tes.sitelain', PASSWORD, 'inactive', 'tes.sitelain'],
  ])('%s: 401 dan pesan yang sama', (_name, username, password, reason, actor) =>
    open(async (sql) => {
      const compare = vi.spyOn(bcrypt, 'compare')
      const err = await login({ username, password }, '10.0.0.1').catch((e: unknown) => e)
      const compared = compare.mock.calls.length
      compare.mockRestore()
      // sekali di setiap kasus, juga untuk akun yang tidak ada: waktu respon tidak membocorkan username
      expect(compared).toBe(1)
      expect(err).toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Username atau password salah. Cek lagi lalu coba masuk.',
      })
      expect(await lastAudit(sql)).toMatchObject({
        siteId: null,
        actor,
        action: 'login_failed',
        entity: 'app_user',
        data: { username, reason },
      })
    }),
  )

  it('tidak ada baris login baru di audit_log site', () =>
    open(async (sql) => {
      const count = async () =>
        (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM bka.audit_log`)[0]?.n
      const before = await count()
      await login({ username: 'tes.safety', password: PASSWORD }, '10.0.0.1')
      await login({ username: 'tes.safety', password: 'salah' }, '10.0.0.1').catch(() => {})
      await recordLogout('tes.safety', '10.0.0.1')
      expect(await lastAudit(sql)).toMatchObject({ action: 'logout', actor: 'tes.safety' })
      expect(await count()).toBe(before)
    }))

  it('findUserById tidak membawa hash password', () =>
    open(async () => {
      expect(await findUserById('tes.safety')).toEqual({
        id: 'tes.safety',
        fullName: 'Tes Safety',
        role: 'safety',
        title: null,
        isActive: true,
      })
      expect(await findUserById('tes.sitelain')).toBeNull()
    }))
})

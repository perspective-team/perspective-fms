// Ganti password wajib lewat route yang asli. DB lokal lewat withCoreRollback (butuh `make site-add SITE=bka`),
// akun dibuat di dalam transaksi tes; Redis di-mock, cookie disegel iron-session yang asli.
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import bcrypt from 'bcryptjs'
import { sealData, unsealData } from 'iron-session'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))
const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}))
const SECRET = 'x'.repeat(32)
vi.mock('@/server/env', () => ({
  env: () => ({ TRUST_PROXY: false, SESSION_SECRET: SECRET, COOKIE_SECURE: false }),
}))
vi.mock('@/server/core-db', () => import('@/server/test-db-mock'))
const coreRedis = {
  incr: vi.fn(async (_key: string) => 1),
  expire: vi.fn(async () => 1),
  del: vi.fn(async (_key: string) => 1),
}
vi.mock('@/server/redis', () => ({ coreRedis: () => coreRedis }))

const { POST } = await import('@/app/api/auth/password/route')
const { POST: logout } = await import('@/app/api/auth/logout/route')
const { passwordStamp } = await import('@/server/sites')
const { currentAccount } = await import('@/server/auth/session')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const TEMP = 'sementara-uji-1'
const NEXT = 'password-baru-uji'
const HASH = bcrypt.hashSync(TEMP, 4)

async function open(fn: (sql: Db) => Promise<void>): Promise<void> {
  await withCoreRollback(async (sql) => {
    ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
    await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES ('uja', 'Uji A', 13, 101)`
    await sql`INSERT INTO core.account (id, full_name, password_hash, must_change_password)
      VALUES ('uji.ganti', 'Uji Ganti', ${HASH}, true)`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.ganti', 'uja', 'owner')`
    bindTx(sql)
    try {
      await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

const seal = async (hash: string) =>
  jar.set(
    'fms_session',
    await sealData({ userId: 'uji.ganti', pw: passwordStamp(hash) }, { password: SECRET }),
  )

async function change(currentPassword: string, newPassword: string) {
  const body = JSON.stringify({ currentPassword, newPassword })
  const res = await POST(new Request('http://x/api/auth/password', { method: 'POST', body }))
  return { status: res.status, body: await res.json() }
}

/** Status dan isi cookie sesudah keluar ('' = dihapus). */
async function signOut() {
  const res = await logout(new Request('http://x/api/auth/logout', { method: 'POST' }))
  return [res.status, jar.get('fms_session')]
}

const row = async (sql: Db) => {
  const [r] = await sql<{ passwordHash: string; mustChangePassword: boolean }[]>`
    SELECT password_hash, must_change_password FROM core.account WHERE id = 'uji.ganti'`
  if (!r) throw new Error('akun uji hilang')
  return r
}
const audits = (sql: Db) =>
  sql<{ siteId: string | null; action: string; entityId: string; data: Record<string, unknown> }[]>`
    SELECT site_id, action, entity_id, data FROM core.audit_log WHERE actor = 'uji.ganti' ORDER BY id`

beforeEach(async () => {
  jar.clear()
  await seal(HASH)
  coreRedis.incr.mockReset().mockResolvedValue(1)
  coreRedis.del.mockClear()
})

describe.skipIf(skip)('ganti password wajib (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  // akunnya owner: route ini tidak boleh lewat requireUser(), yang menolak semua POST dari role itu
  it('benar: hash baru, must_change_password false, cookie baru, audit user_password_change', () =>
    open(async (sql) => {
      const before = jar.get('fms_session')
      expect(await change(TEMP, NEXT)).toEqual({ status: 200, body: { data: { redirectTo: '/uja' } } })
      const r = await row(sql)
      expect(r.mustChangePassword).toBe(false)
      expect(await bcrypt.compare(NEXT, r.passwordHash)).toBe(true)
      expect(jar.get('fms_session')).not.toBe(before)
      expect(await unsealData(jar.get('fms_session') ?? '', { password: SECRET })).toEqual({
        userId: 'uji.ganti',
        pw: passwordStamp(r.passwordHash),
        loginAt: expect.any(Number),
      })
      // tanpa IP dan perangkat: baris ini disimpan terus, tidak seperti baris login
      expect(await audits(sql)).toEqual([
        { siteId: null, action: 'user_password_change', entityId: 'uji.ganti', data: {} },
      ])
      expect(await currentAccount()).toMatchObject({ id: 'uji.ganti', mustChangePassword: false })
    }))

  it('sesi lain dengan password sementara mati sesudah password diganti', () =>
    open(async () => {
      await change(TEMP, NEXT)
      await seal(HASH)
      expect(await currentAccount()).toBeNull()
      expect((await change(TEMP, 'password-si-pembajak')).status).toBe(401)
    }))

  it('password sementara salah: 401 dan ikut pembatas percobaan login', () =>
    open(async (sql) => {
      const res = await change('salah', NEXT)
      expect([res.status, res.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS'])
      expect(coreRedis.incr.mock.calls.flat()).toEqual(['rl:login:uji.ganti', 'rl:login:uji.ganti:direct'])
      expect(coreRedis.del).not.toHaveBeenCalled()
      coreRedis.incr.mockResolvedValue(21)
      // password benar pun ditahan
      expect((await change(TEMP, NEXT)).status).toBe(429)
      expect((await row(sql)).passwordHash).toBe(HASH)
      expect((await audits(sql)).map((a) => a.action)).toContain('login_failed')
    }))

  it('password baru sama dengan yang lama, atau di bawah 12 karakter: 400', () =>
    open(async (sql) => {
      for (const next of [TEMP, 'a'.repeat(11), 'a'.repeat(73)]) {
        const res = await change(TEMP, next)
        expect(res.status, next).toBe(400)
        expect(JSON.stringify(res.body)).not.toContain(next)
      }
      expect(await row(sql)).toEqual({ passwordHash: HASH, mustChangePassword: true })
    }))

  it('akun yang tidak wajib ganti: 409, hash tidak berubah', () =>
    open(async (sql) => {
      await sql`UPDATE core.account SET must_change_password = false WHERE id = 'uji.ganti'`
      expect((await change(TEMP, NEXT)).status).toBe(409)
      expect((await row(sql)).passwordHash).toBe(HASH)
    }))

  it('direset orang lain tepat sesudah password dicocokkan: 409, reset itu yang berlaku', () =>
    open(async (sql) => {
      const other = bcrypt.hashSync('reset-orang-lain', 4)
      const hash = bcrypt.hash.bind(bcrypt)
      const spy = vi.spyOn(bcrypt, 'hash').mockImplementationOnce(async (pw: string) => {
        await sql`UPDATE core.account SET password_hash = ${other} WHERE id = 'uji.ganti'`
        return hash(pw, 4)
      })
      const before = jar.get('fms_session')
      expect((await change(TEMP, NEXT)).status).toBe(409)
      spy.mockRestore()
      expect(await row(sql)).toEqual({ passwordHash: other, mustChangePassword: true })
      expect(jar.get('fms_session')).toBe(before)
      expect(await audits(sql)).toHaveLength(0)
    }))

  it('tanpa sesi: 401', () =>
    open(async () => {
      jar.clear()
      expect((await change(TEMP, NEXT)).status).toBe(401)
    }))

  it('audit tidak memuat password lama, password baru, atau "$2"', () =>
    open(async (sql) => {
      await change('tebakan-yang-salah', NEXT)
      await change(TEMP, NEXT)
      const text = JSON.stringify(await audits(sql))
      expect(text).toContain('user_password_change')
      for (const secret of [TEMP, NEXT, 'tebakan-yang-salah', '$2']) expect(text).not.toContain(secret)
    }))

  it('wajib ganti password: logout tetap bisa', () =>
    open(async (sql) => {
      expect(await signOut()).toEqual([200, ''])
      expect((await audits(sql)).map((a) => a.action)).toEqual(['logout'])
    }))

  it('logout dengan cookie yang sudah mati: cookie dihapus, tanpa baris log atas nama akun itu', () =>
    open(async (sql) => {
      await seal('hash-lama')
      expect(await signOut()).toEqual([200, ''])
      expect(await audits(sql)).toHaveLength(0)
    }))
})

it('logout saat core tidak bisa dibaca: cookie tetap dihapus', async () => {
  expect(await signOut()).toEqual([200, ''])
})

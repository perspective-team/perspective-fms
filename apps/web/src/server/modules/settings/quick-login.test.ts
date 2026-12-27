// Saklar Masuk cepat lewat route yang asli, dengan pintu akun yang asli. DB lokal lewat withCoreRollback.
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie }))
vi.mock('@/server/env', () => ({ env: () => ({ SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }) }))
vi.mock('@/server/core-db', () => import('@/server/test-db-mock'))
vi.mock('@/server/shift-schedule', () => ({ syncShiftSchedule: async () => {} }))
vi.mock('@/server/site-context', async (orig) => ({
  ...(await orig<object>()),
  requestSite: async () => ({ id: 'uja', name: 'uja', redisDb: 13 }),
}))

const { GET, PUT } = await import('@/app/api/settings/quick-login/route')
const { activeAccount, passwordStamp } = await import('@/server/sites')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const signedIn = (userId: string) => ({ userId, pw: passwordStamp('x') })

async function open(fn: (sql: Db) => Promise<void>): Promise<void> {
  await withCoreRollback(async (sql) => {
    ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
    await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES ('uja', 'Uji A', 13, 101)`
    await sql`INSERT INTO core.account (id, full_name, password_hash, global_role, is_demo) VALUES
      ('uji.dev', 'Dev', 'x', 'developer', false), ('uji.pusat', 'Pusat', 'x', 'central_admin', false),
      ('uji.admin', 'Admin', 'x', NULL, false), ('uji.demo', 'Demo', 'x', NULL, true)`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES
      ('uji.admin', 'uja', 'admin'), ('uji.demo', 'uja', 'dispatcher')`
    await sql`UPDATE core.app_setting SET quick_login_enabled = true, updated_by = NULL, updated_at = NULL`
    bindTx(sql)
    try {
      await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

const url = 'http://x/api/settings/quick-login'
const get = async () => {
  const res = await GET()
  return { status: res.status, data: (await res.json()).data }
}
const put = async (body: unknown) => {
  const res = await PUT(new Request(url, { method: 'PUT', body: JSON.stringify(body) }))
  return { status: res.status, data: (await res.json()).data }
}
const audits = (sql: Db) =>
  sql`SELECT site_id, actor, entity, entity_id, data FROM core.audit_log
    WHERE action = 'quick_login_update' AND actor IN ('uji.dev', 'uji.pusat', 'uji.admin', 'uji.demo') ORDER BY id`

beforeEach(() => {
  cookie = signedIn('uji.dev')
})

describe.skipIf(skip)('saklar Masuk cepat (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it.each(['uji.admin', 'uji.pusat', 'uji.demo'])('%s: GET dan PUT 403', (id) =>
    open(async (sql) => {
      cookie = signedIn(id)
      expect((await get()).status).toBe(403)
      expect((await put({ enabled: false })).status).toBe(403)
      cookie = signedIn('uji.dev')
      expect((await get()).data.enabled).toBe(true)
      expect(await audits(sql)).toHaveLength(0)
    }),
  )

  it('PUT menulis core.audit_log quick_login_update { from, to } di transaksi yang sama; nilai sama tidak menulis', () =>
    open(async (sql) => {
      expect(await get()).toEqual({ status: 200, data: { enabled: true, updatedBy: null, updatedAt: null } })
      expect(await put({ enabled: true })).toEqual({
        status: 200,
        data: { enabled: true, updatedBy: null, updatedAt: null },
      })
      expect(await audits(sql)).toHaveLength(0)
      const off = await put({ enabled: false })
      expect(off).toMatchObject({ status: 200, data: { enabled: false, updatedBy: 'uji.dev' } })
      expect(off.data.updatedAt).toEqual(expect.any(String))
      expect(await get()).toEqual(off)
      expect(await audits(sql)).toEqual([
        {
          siteId: null,
          actor: 'uji.dev',
          entity: 'app_setting',
          entityId: 'quick_login',
          data: { from: true, to: false },
        },
      ])
    }))

  it('audit gagal ditulis: saklar tidak berubah', () =>
    open(async (sql) => {
      await sql`ALTER TABLE core.audit_log ADD CONSTRAINT uji_tolak CHECK (action <> 'quick_login_update') NOT VALID`
      expect((await put({ enabled: false })).status).toBe(500)
      expect((await get()).data.enabled).toBe(true)
    }))

  it('developer yang mematikan tidak terkunci: akun demo keluar, ia bisa menyalakan lagi', () =>
    open(async () => {
      await put({ enabled: false })
      expect(await activeAccount(signedIn('uji.demo'))).toBeNull()
      expect((await get()).status).toBe(200)
      expect((await put({ enabled: true })).data.enabled).toBe(true)
      expect(await activeAccount(signedIn('uji.demo'))).toMatchObject({ id: 'uji.demo' })
    }))

  it('akun developer tidak bisa jadi akun demo: ditolak database', () =>
    open(async (sql) => {
      await expect(
        sql.begin((tx) => tx`UPDATE core.account SET is_demo = true WHERE id = 'uji.dev'`),
      ).rejects.toThrow()
    }))

  it.each([{}, { enabled: 'false' }, { enabled: null }])('body %j: 400', (body) =>
    open(async () => expect((await put(body)).status).toBe(400)),
  )
})

// Batas hauler per fleet lewat route yang asli, dengan pintu akun yang asli. DB lokal lewat withCoreRollback.
import { createDb, type Db } from '@fms/db'
import { dbReady, testDbUrl, withCoreRollback } from '@fms/db/test-db'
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
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
const ui = vi.hoisted(() => [] as unknown[])
vi.mock('@/server/ops', () => ({ publishUi: async (e: unknown) => void ui.push(e) }))
vi.mock('@/server/shift-schedule', () => ({ syncShiftSchedule: async () => {} }))
vi.mock('@/server/site-context', async (orig) => ({
  ...(await orig<object>()),
  requestSite: async () => ({ id: 'uja', name: 'uja', redisDb: 13 }),
}))

const { GET, PUT } = await import('@/app/api/settings/fleet-limit/route')
const { passwordStamp } = await import('@/server/sites')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const signedIn = (userId: string) => ({ userId, pw: passwordStamp('x') })

async function open(fn: (sql: Db) => Promise<void>): Promise<void> {
  await withCoreRollback(async (sql) => {
    ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
    await sql`DELETE FROM site_setting WHERE key = 'fleet_limit'`
    await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES ('uja', 'Uji A', 13, 101)`
    await sql`INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES
      ('uji.dev', 'Dev', 'x', 'developer'), ('uji.pusat', 'Pusat', 'x', 'central_admin'), ('uji.admin', 'Admin', 'x', NULL)`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.admin', 'uja', 'admin')`
    bindTx(sql)
    try {
      await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

const get = async () => {
  const res = await GET()
  return { status: res.status, body: await res.json() }
}
const put = async (body: unknown) => {
  const res = await PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() }
}
const audits = (sql: Db) =>
  sql`SELECT actor, entity, entity_id, data FROM audit_log WHERE action = 'fleet_limit_update' AND actor LIKE 'uji.%' ORDER BY id`

beforeEach(() => {
  cookie = signedIn('uji.dev')
  ui.length = 0
})

describe.skipIf(skip)('batas hauler per fleet (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it.each(['uji.admin', 'uji.pusat'])('%s: GET dan PUT 403', (id) =>
    open(async (sql) => {
      cookie = signedIn(id)
      expect((await get()).status).toBe(403)
      expect((await put({ maxTrucks: 80 })).status).toBe(403)
      expect(await audits(sql)).toHaveLength(0)
    }),
  )

  it('bawaan 60, simpan 80 tercatat sekali, layar lain dikabari', () =>
    open(async (sql) => {
      expect((await get()).body.data).toEqual({ maxTrucks: 60 })
      expect(await put({ maxTrucks: 80 })).toMatchObject({ status: 200, body: { data: { maxTrucks: 80 } } })
      expect(ui).toEqual([{ type: 'site_changed', data: { kind: 'fleets' } }])
      await put({ maxTrucks: 80 })
      expect((await get()).body.data).toEqual({ maxTrucks: 80 })
      expect(await audits(sql)).toEqual([
        { actor: 'uji.dev', entity: 'site_setting', entityId: 'fleet_limit', data: { from: 60, to: 80 } },
      ])
    }))

  it('simpan mengunci setelan: developer lain menunggu, jadi angka lama di log pasti benar', () =>
    open(async () => {
      await put({ maxTrucks: 80 })
      const other = createDb(testDbUrl(), { max: 1 })
      try {
        const [r] = await other<{ free: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext('fleet_limit')) AS free`
        expect(r?.free).toBe(false)
      } finally {
        await other.end({ timeout: 5 })
      }
    }))

  it.each([{}, { maxTrucks: 0 }, { maxTrucks: 201 }, { maxTrucks: 1.5 }, { maxTrucks: '80' }])(
    'body %j: 400',
    (body) =>
      open(async () => {
        expect((await put(body)).status).toBe(400)
        expect((await get()).body.data).toEqual({ maxTrucks: 60 })
      }),
  )

  it('nilai rusak di database: kembali ke 60', () =>
    open(async (sql) => {
      await sql`INSERT INTO site_setting (key, value) VALUES ('fleet_limit', '{"maxTrucks": "banyak"}')`
      expect((await get()).body.data).toEqual({ maxTrucks: 60 })
    }))
})

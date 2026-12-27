// Akses dan role diputuskan dari core di tiap request, cookie cuma dipercaya untuk userId. DB lokal lewat
// withCoreRollback: akun dan site uji dibuat di dalam transaksi tes.
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindTx, core } from '@/server/test-db-mock'
import { addUser } from '../../../../../packages/db/src/seed/user'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie }))
vi.mock('../env', () => ({ env: () => ({ SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }) }))
vi.mock('../core-db', () => import('@/server/test-db-mock'))
let site = 'uja'
vi.mock('../site-context', async (orig) => ({
  ...(await orig<object>()),
  requestSite: async () => ({ id: site, name: site, redisDb: 13 }),
}))

const { currentAccount, currentUser, RENEW_MAX_MS, renewSession, requireAccount, requireUser, userForSite } =
  await import('./session')
const { accountSites, activeAccount, passwordStamp } = await import('../sites')
const { handleGlobal, ok, toErrorResponse } = await import('../http')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

async function open(fn: (sql: Db) => Promise<void>): Promise<void> {
  await withCoreRollback(async (sql) => {
    ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
    await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES ('uja', 'Uji A', 13, 101), ('ujb', 'Uji B', 14, 102)`
    await sql`INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES
      ('uji.disp', 'Rizky', 'x', NULL), ('uji.dev', 'Dev', 'x', 'developer'), ('uji.pusat', 'Pusat', 'x', 'central_admin')`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.disp', 'uja', 'dispatcher')`
    bindTx(sql)
    try {
      await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

/** Cookie sesudah login: hash password akun uji 'x'. */
const signedIn = (userId: string) => ({ userId, pw: passwordStamp('x') })

const DISPATCHER = { userId: 'uji.disp', name: 'Rizky', role: 'dispatcher', baseRole: 'dispatcher' }

async function refusal(): Promise<{ status: number; body: unknown }> {
  const err = await requireUser().then(
    () => null,
    (e: unknown) => e,
  )
  if (!err) throw new Error('seharusnya ditolak')
  const res = toErrorResponse(err)
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  site = 'uja'
  cookie = signedIn('uji.disp')
})

it('perpanjang sesi: paling sering sekali sejam, berakhir 30 hari sesudah login, cookie tanpa waktu login tidak', async () => {
  const save = vi.fn()
  const HOUR = 3_600_000
  const login = 1_000 * 24 * HOUR
  cookie = { ...signedIn('uji.disp'), loginAt: login, save }
  await renewSession(login + HOUR)
  await renewSession(login + 1.5 * HOUR)
  expect(save).toHaveBeenCalledTimes(1)
  await renewSession(login + 2 * HOUR)
  expect(save).toHaveBeenCalledTimes(2)
  await renewSession(login + RENEW_MAX_MS + 1)
  cookie = { ...signedIn('uji.disp'), save }
  await renewSession(login)
  cookie = { loginAt: login, save }
  await renewSession(login)
  expect(save).toHaveBeenCalledTimes(2)
})

describe.skipIf(skip)('sesi control room (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it('role dari core.account_site untuk site yang diminta', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.disp', 'ujb', 'safety')`
      expect(await currentUser()).toEqual(DISPATCHER)
      site = 'ujb'
      expect(await requireUser()).toMatchObject({ role: 'safety', baseRole: 'safety' })
    }))

  it('cookie lama { userId, role: "developer" } milik dispatcher: role tetap dispatcher', () =>
    open(async () => {
      cookie = { ...signedIn('uji.disp'), role: 'developer', name: 'Palsu' }
      expect(await currentUser()).toEqual(DISPATCHER)
      site = 'ujb'
      expect(await currentUser()).toBeNull()
    }))

  it('tanpa akses dan site tidak dikenal: currentUser null, requireUser 404 yang sama persis', () =>
    open(async () => {
      site = 'ujb'
      expect(await currentUser()).toBeNull()
      expect(await currentAccount()).toMatchObject({ id: 'uji.disp' })
      const denied = await refusal()
      expect(denied).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } })
      site = 'xyz'
      expect(await refusal()).toEqual(denied)
    }))

  it('tanpa cookie, atau akun di cookie sudah tidak ada: requireUser 401', () =>
    open(async () => {
      for (const c of [{}, signedIn('uji.hilang')]) {
        cookie = c
        expect(await currentAccount()).toBeNull()
        expect(await currentUser()).toBeNull()
        expect(await refusal()).toMatchObject({ status: 401 })
      }
    }))

  it('akses dicabut berlaku di request berikutnya: 404', () =>
    open(async (sql) => {
      expect(await currentUser()).toEqual(DISPATCHER)
      await sql`UPDATE core.account_site SET is_active = false WHERE account_id = 'uji.disp'`
      expect(await refusal()).toMatchObject({ status: 404 })
    }))

  it.each(['uji.disp', 'uji.dev'])(
    'site dinonaktifkan: %s dapat 404 walau daftar site masih di cache',
    (id) =>
      open(async (sql) => {
        cookie = signedIn(id)
        expect(await currentUser()).not.toBeNull()
        await sql`UPDATE core.site SET is_active = false WHERE id = 'uja'`
        expect(await refusal()).toMatchObject({ status: 404 })
      }),
  )

  it.each(['uji.disp', 'uji.dev'])('akun %s dinonaktifkan: 401', (id) =>
    open(async (sql) => {
      cookie = signedIn(id)
      expect(await currentUser()).not.toBeNull()
      await sql`UPDATE core.account SET is_active = false WHERE id = ${id}`
      expect(await currentAccount()).toBeNull()
      expect(await refusal()).toMatchObject({ status: 401 })
    }),
  )

  it.each([
    ['developer', 'uji.dev', 'developer'],
    ['central_admin', 'uji.pusat', 'admin'],
  ])('%s: bisa di semua site tanpa baris account_site, role = globalRole', (role, id, baseRole) =>
    open(async () => {
      cookie = signedIn(id)
      for (const s of ['uja', 'ujb']) {
        site = s
        expect(await currentUser()).toMatchObject({ role, baseRole })
      }
    }),
  )

  describe('owner cuma melihat', () => {
    const call = (method: string) =>
      handleGlobal(async (_req: Request) => ok(await requireUser()))(
        new Request('http://x/api/y', { method }),
      )
    const asOwner = (fn: () => Promise<void>) =>
      open(async (sql) => {
        await sql`UPDATE core.account_site SET role_id = 'owner' WHERE account_id = 'uji.disp'`
        await fn()
      })

    it.each(['GET', 'HEAD'])('%s boleh', (method) =>
      asOwner(async () => expect((await call(method)).status).toBe(200)),
    )

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s ditolak 403', (method) =>
      asOwner(async () => {
        const res = await call(method)
        expect(res.status).toBe(403)
        expect((await res.json()).error).toEqual({
          code: 'FORBIDDEN',
          message: 'Role Owner hanya bisa melihat. Minta admin kalau ada data yang perlu diubah.',
        })
      }),
    )

    it('di luar handle(), method tidak diketahui: ditolak', () =>
      asOwner(async () => expect(await refusal()).toMatchObject({ status: 403 })))

    it('role lain tetap boleh menulis', () => open(async () => expect((await call('POST')).status).toBe(200)))

    it('owner di satu site, dispatcher di site lain: cuma ditahan di site pertama', () =>
      open(async (sql) => {
        await sql`UPDATE core.account_site SET role_id = 'owner' WHERE account_id = 'uji.disp'`
        await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.disp', 'ujb', 'dispatcher')`
        expect((await call('POST')).status).toBe(403)
        site = 'ujb'
        expect((await call('POST')).status).toBe(200)
      }))
  })

  it('hash berubah sesudah login: activeAccount null, walau password sudah diganti pemilik', () =>
    open(async (sql) => {
      expect(await activeAccount(cookie)).toMatchObject({ id: 'uji.disp' })
      await sql`UPDATE core.account SET password_hash = 'reset', must_change_password = true WHERE id = 'uji.disp'`
      expect(await activeAccount(cookie)).toBeNull()
      await sql`UPDATE core.account SET password_hash = 'baru', must_change_password = false WHERE id = 'uji.disp'`
      expect(await activeAccount(cookie)).toBeNull()
      expect(await refusal()).toMatchObject({ status: 401 })
    }))

  it('mati: activeAccount akun demo null; akun biasa dan developer tetap ada', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.account (id, full_name, password_hash, is_demo) VALUES ('uji.demo', 'Demo', 'x', true)`
      await sql`UPDATE core.app_setting SET quick_login_enabled = true`
      expect(await activeAccount(signedIn('uji.demo'))).toMatchObject({ id: 'uji.demo' })
      await sql`UPDATE core.app_setting SET quick_login_enabled = false`
      expect(await activeAccount(signedIn('uji.demo'))).toBeNull()
      for (const id of ['uji.disp', 'uji.dev', 'uji.pusat'])
        expect(await activeAccount(signedIn(id))).toMatchObject({ id })
    }))

  it('akun demo yang diberi password sendiri lewat user-add tidak ikut saklar', () =>
    open(async (sql) => {
      await sql`UPDATE core.app_setting SET quick_login_enabled = false`
      await sql`INSERT INTO core.account (id, full_name, password_hash, is_demo) VALUES ('uji.demo', 'Demo', 'x', true)`
      await addUser(core(), 'uja', {
        username: 'uji.demo',
        role: 'manager',
        name: 'Orang',
        title: null,
        password: 'rahasia-panjang-1',
        same: false,
      })
      const [row] = await sql<{ passwordHash: string }[]>`
        SELECT password_hash FROM core.account WHERE id = 'uji.demo'`
      const cookie = { userId: 'uji.demo', pw: passwordStamp(row?.passwordHash ?? '') }
      expect(await activeAccount(cookie)).toMatchObject({ id: 'uji.demo' })
    }))

  it('cookie tanpa pw: null', () =>
    open(async () => {
      cookie = { userId: 'uji.disp' }
      expect(await activeAccount(cookie)).toBeNull()
      expect(await accountSites(cookie)).toEqual({ account: null, sites: [] })
      expect(await currentAccount()).toBeNull()
      expect(await refusal()).toMatchObject({ status: 401 })
    }))

  it('wajib ganti password: currentUser null, requireUser 403 PASSWORD_CHANGE_REQUIRED, accountSites sites []', () =>
    open(async (sql) => {
      await sql`UPDATE core.account SET must_change_password = true WHERE id = 'uji.disp'`
      expect(await currentUser()).toBeNull()
      expect(await userForSite(cookie, 'uja')).toBeNull()
      expect(await accountSites(cookie)).toMatchObject({ account: { id: 'uji.disp' }, sites: [] })
      const required = { status: 403, body: { error: { code: 'PASSWORD_CHANGE_REQUIRED' } } }
      expect(await refusal()).toMatchObject(required)
      await expect(requireAccount()).rejects.toMatchObject({ status: 403, code: 'PASSWORD_CHANGE_REQUIRED' })
      // sama untuk site yang tidak ada: tidak membocorkan daftar site
      site = 'xyz'
      expect(await refusal()).toMatchObject(required)
    }))

  it('requireAccount: tanpa akun 401, selain itu akunnya', () =>
    open(async () => {
      expect(await requireAccount()).toMatchObject({ id: 'uji.disp' })
      cookie = {}
      await expect(requireAccount()).rejects.toMatchObject({ status: 401 })
    }))

  it('userForSite: role di site itu, null tanpa akses', () =>
    open(async () => {
      expect(await userForSite(cookie, 'uja')).toEqual(DISPATCHER)
      expect(await userForSite(cookie, 'ujb')).toBeNull()
      expect(await userForSite({}, 'uja')).toBeNull()
    }))

  it('currentAccount tidak membawa hash password', () =>
    open(async () => {
      expect(await currentAccount()).not.toHaveProperty('passwordHash')
    }))
})

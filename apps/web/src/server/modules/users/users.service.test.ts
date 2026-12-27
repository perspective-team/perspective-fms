// Pengguna lewat route yang asli, dengan pintu akun yang asli dan akun database `fms_core`.
import { readdirSync, readFileSync } from 'node:fs'
import { coreDbUrl, createDb, type Db } from '@fms/db'
import { adminDbUrl, asRootDb, dbReady, withCoreRoleRollback } from '@fms/db/test-db'
import type { UserAdminRow, UsersData } from '@fms/shared'
import bcrypt from 'bcryptjs'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie }))
vi.mock('@/server/env', () => ({ env: () => ({ SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }) }))
let conn: Db
vi.mock('@/server/core-db', () => ({ core: () => conn }))
let auditFails = false
vi.mock('@fms/db', async (orig) => {
  const real = await orig<typeof import('@fms/db')>()
  return {
    ...real,
    insertCoreAudit: async (...a: Parameters<typeof real.insertCoreAudit>) => {
      if (auditFails) throw new Error('uji: audit gagal')
      return real.insertCoreAudit(...a)
    },
  }
})

const users = await import('@/app/api/users/route')
const statusRoute = await import('@/app/api/users/[id]/status/route')
const globalRoleRoute = await import('@/app/api/users/[id]/global-role/route')
const passwordRoute = await import('@/app/api/users/[id]/password/route')
const siteRoute = await import('@/app/api/users/[id]/sites/[siteId]/route')
const service = await import('./users.service')
const { passwordStamp } = await import('@/server/sites')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const req = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/users', {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const answer = async (res: Response) => ({
  status: res.status,
  headers: res.headers,
  ...((await res.json()) as {
    // biome-ignore lint/suspicious/noExplicitAny: isi balasan berbeda tiap route
    data?: any
    error?: { code: string; message: string }
  }),
})
const ctx = <P>(params: P) => ({ params: Promise.resolve(params) })
const list = async () => answer(await users.GET())
const create = async (body: object) =>
  answer(await users.POST(req('POST', { username: 't5-baru', fullName: 'Baru', grants: [], ...body })))
const grant = async (id: string, siteId: string, body: object) =>
  answer(await siteRoute.PUT(req('PUT', body), ctx({ id, siteId })))
const status = async (id: string, isActive: boolean) =>
  answer(await statusRoute.PUT(req('PUT', { isActive }), ctx({ id })))
const globalRole = async (id: string, value: string | null) =>
  answer(await globalRoleRoute.PUT(req('PUT', { globalRole: value }), ctx({ id })))
const reset = async (id: string) => answer(await passwordRoute.POST(req('POST'), ctx({ id })))

const as = (userId: string) => {
  cookie = { userId, pw: passwordStamp('x') }
}
const audits = () =>
  conn<
    { siteId: string | null; actor: string; action: string; entity: string; entityId: string; data: object }[]
  >`
    SELECT site_id, actor, action, entity, entity_id, data FROM core.audit_log WHERE entity_id LIKE 't5-%' ORDER BY id`
const access = (id: string) =>
  conn<{ siteId: string; roleId: string; isActive: boolean }[]>`
    SELECT site_id, role_id, is_active FROM core.account_site WHERE account_id = ${id} ORDER BY site_id`
const account = async (id: string) =>
  (
    await conn`SELECT is_active, global_role, must_change_password, password_hash FROM core.account WHERE id = ${id}`
  )[0]

/** Site t5a dan t5b, dan satu akun per jenis pelaku. `t5-dua` punya akses di dua-duanya. */
const open = (fn: () => Promise<void>) =>
  withCoreRoleRollback(async (sql) => {
    ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
    await sql`INSERT INTO core.site (id, name, redis_db, sort)
      SELECT v.id, v.name, n.g, v.sort
      FROM (VALUES (1, 't5a', 'Uji T5A', 201), (2, 't5b', 'Uji T5B', 202)) v(k, id, name, sort)
      JOIN (SELECT g, row_number() OVER (ORDER BY g) AS k FROM generate_series(1, 15) g
            WHERE g NOT IN (SELECT redis_db FROM core.site)) n USING (k)`
    await sql`INSERT INTO core.account (id, full_name, password_hash, global_role, is_demo) VALUES
      ('t5-dev', 'Dev', 'x', 'developer', false), ('t5-pusat', 'Pusat', 'x', 'central_admin', false),
      ('t5-admin-a', 'Admin A', 'x', NULL, false), ('t5-demo', 'Demo', 'x', NULL, true),
      ('t5-disp', 'Disp A', 'x', NULL, false), ('t5-lain', 'Orang B', 'x', NULL, false),
      ('t5-dua', 'Dua Site', 'x', NULL, false), ('t5-owner', 'Owner A', 'x', NULL, false)`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id, is_active) VALUES
      ('t5-admin-a', 't5a', 'admin', true), ('t5-demo', 't5a', 'admin', true),
      ('t5-disp', 't5a', 'dispatcher', true), ('t5-lain', 't5b', 'dispatcher', true),
      ('t5-dua', 't5a', 'manager', true), ('t5-dua', 't5b', 'manager', false),
      ('t5-owner', 't5a', 'owner', true), ('t5-owner', 't5b', 'admin', false)`
    await sql`UPDATE core.app_setting SET quick_login_enabled = true`
    conn = asRootDb(sql)
    as('t5-admin-a')
    await fn()
  })

const EVERY_WRITE: [string, () => ReturnType<typeof status>][] = [
  ['POST users', () => create({ grants: [{ siteId: 't5a', roleId: 'safety' }] })],
  ['PUT sites', () => grant('t5-disp', 't5a', { roleId: 'safety', isActive: true })],
  ['PUT status', () => status('t5-disp', false)],
  ['PUT global-role', () => globalRole('t5-disp', 'central_admin')],
  ['POST password', () => reset('t5-disp')],
]

describe.skipIf(skip)('pengguna (DB sungguhan, akun fms_core)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it('akun baru: must_change_password true, password sementara cocok dengan hash, muncul sekali di balasan', () =>
    open(async () => {
      const r = await create({
        username: ' T5-Baru ',
        fullName: ' Budi S. ',
        title: '',
        grants: [{ siteId: 't5a', roleId: 'safety' }],
      })
      expect(r.status).toBe(201)
      expect(r.headers.get('cache-control')).toBe('no-store')
      const { temporaryPassword: pw, user } = r.data
      expect(pw).toMatch(/^[\w-]{12}$/)
      expect(JSON.stringify(r.data).split(pw)).toHaveLength(2)
      expect(user).toEqual({
        id: 't5-baru',
        fullName: 'Budi S.',
        title: null,
        isActive: true,
        globalRole: null,
        isDemo: false,
        mustChangePassword: true,
        grants: [{ siteId: 't5a', roleId: 'safety', isActive: true }],
        otherSites: false,
        denied: { global_role: 'developer_only' },
      })
      const saved = await account('t5-baru')
      expect(saved?.mustChangePassword).toBe(true)
      expect(await bcrypt.compare(pw, saved?.passwordHash)).toBe(true)
    }))

  it('daftar untuk admin t5a: tanpa akun t5b, tanpa developer dan admin pusat; akun dua site otherSites true dan tidak memuat "t5b"', () =>
    open(async () => {
      // dulu orang site ini, sekarang developer: barisnya masih ada tapi tidak ikut terdaftar
      await conn`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('t5-dev', 't5a', 'dispatcher')`
      const r = await list()
      const data = r.data as UsersData
      expect(data.users.map((u) => u.id).sort()).toEqual([
        't5-admin-a',
        't5-demo',
        't5-disp',
        't5-dua',
        't5-owner',
      ])
      expect(JSON.stringify(data)).not.toMatch(/t5b/i)
      expect(data.sites).toEqual([{ id: 't5a', name: 'Uji T5A' }])
      expect(data.me).toEqual({ id: 't5-admin-a', globalRole: null, canEdit: true })
      // wewenang paling tinggi dulu, role buatan sendiri di bawah role dasarnya
      const builtin = ['admin', 'owner', 'manager', 'dispatcher', 'safety', 'maintenance']
      expect(data.roles.map((x) => x.id).filter((id) => builtin.includes(id))).toEqual(builtin)
      expect(data.roles.filter((x) => ['developer', 'central_admin'].includes(x.id))).toEqual([])
      const by = (id: string) => data.users.find((u) => u.id === id) as UserAdminRow
      expect(by('t5-dua')).toMatchObject({
        otherSites: true,
        grants: [{ siteId: 't5a', roleId: 'manager', isActive: true }],
        denied: { status: 'other_site', reset: 'other_site', global_role: 'developer_only' },
      })
      expect(by('t5-dua').denied.grant).toBeUndefined()
      expect(by('t5-disp')).toMatchObject({ otherSites: false, denied: { global_role: 'developer_only' } })
      expect(by('t5-admin-a').denied).toMatchObject({ grant: 'self', status: 'self', reset: 'self' })
      expect(JSON.stringify(data)).not.toContain('password_hash')
      expect(JSON.stringify(data)).not.toContain('passwordHash')
    }))

  it('daftar untuk admin pusat dan developer: semua akun dan site aktif', () =>
    open(async () => {
      await conn`UPDATE core.site SET is_active = false WHERE id = 't5b'`
      for (const id of ['t5-pusat', 't5-dev']) {
        as(id)
        const data = (await list()).data as UsersData
        expect(data.users.map((u) => u.id)).toEqual(expect.arrayContaining(['t5-dev', 't5-lain', 't5-pusat']))
        expect(data.sites.map((s) => s.id)).toContain('t5a')
        expect(data.sites.map((s) => s.id)).not.toContain('t5b')
      }
    }))

  it.each(['t5-disp', 't5-owner'])('%s bukan admin: baca dan semua tulis 403', (id) =>
    open(async () => {
      as(id)
      expect((await list()).status).toBe(403)
      for (const [name, write] of EVERY_WRITE) expect((await write()).status, name).toBe(403)
      expect(await audits()).toHaveLength(0)
    }),
  )

  it('admin demo: daftar terbuka dengan canEdit false, semua tulis 403', () =>
    open(async () => {
      as('t5-demo')
      const { data } = await list()
      expect(data.me.canEdit).toBe(false)
      expect(data.users[0].denied).toEqual({
        grant: 'demo_actor',
        status: 'demo_actor',
        reset: 'demo_actor',
        global_role: 'demo_actor',
      })
      for (const [name, write] of EVERY_WRITE) expect((await write()).status, name).toBe(403)
      expect(await audits()).toHaveLength(0)
    }))

  it('site lain, site yang tidak ada, dan akun yang tidak ada: 404 dengan pesan yang sama', () =>
    open(async () => {
      const role = { roleId: 'safety', isActive: true }
      const all = [
        await grant('t5-disp', 't5b', role),
        await grant('t5-disp', 't5zz', role),
        await grant('t5-lain', 't5a', role),
        await status('t5-tidak-ada', false),
        await reset('t5-lain'),
        await create({ grants: [{ siteId: 't5b', roleId: 'safety' }] }),
      ]
      as('t5-pusat')
      all.push(await grant('t5-disp', 't5zz', role), await status('t5-tidak-ada', false))
      for (const r of all) expect([r.status, r.error]).toEqual([404, all[0]?.error])
    }))

  it('akun global yang punya baris di site admin: 404 di semua tulis, sama dengan akun yang tidak ada', () =>
    open(async () => {
      await conn`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('t5-pusat', 't5a', 'dispatcher')`
      const missing = await status('t5-tidak-ada', false)
      for (const r of [
        await grant('t5-pusat', 't5a', { roleId: 'safety', isActive: true }),
        await status('t5-pusat', false),
        await globalRole('t5-pusat', null),
        await reset('t5-pusat'),
      ])
        expect([r.status, r.error]).toEqual([404, missing.error])
    }))

  it('site nonaktif: tulis ditolak 404 untuk admin site dan admin pusat', () =>
    open(async () => {
      await conn`UPDATE core.site SET is_active = false WHERE id = 't5a'`
      // t5b tetap aktif, jadi admin ini masih admin di satu site
      await conn`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('t5-admin-a', 't5b', 'admin')`
      for (const id of ['t5-admin-a', 't5-pusat']) {
        as(id)
        expect((await grant('t5-disp', 't5a', { roleId: 'safety', isActive: true })).status, id).toBe(404)
        expect((await create({ grants: [{ siteId: 't5a', roleId: 'safety' }] })).status, id).toBe(404)
      }
      expect((await access('t5-disp'))[0]?.roleId).toBe('dispatcher')
      expect(await audits()).toHaveLength(0)
    }))

  it('role buatan sendiri: tidak bisa mengelola pengguna, tapi bisa diberikan', () =>
    open(async () => {
      await conn`INSERT INTO core.role (id, name, sort, home_key, base_role)
        VALUES ('c_t5', 'Uji T5', 99, 'live', 'manager')`
      const r = await grant('t5-disp', 't5a', { roleId: 'c_t5', isActive: true })
      expect([r.status, r.data?.user.grants]).toEqual([
        200,
        [{ siteId: 't5a', roleId: 'c_t5', isActive: true }],
      ])
      as('t5-disp')
      expect((await list()).status).toBe(403)
      for (const [name, write] of EVERY_WRITE) expect((await write()).status, name).toBe(403)
    }))

  it('akun demo dan bukan admin ditolak sebelum hash password dihitung', () =>
    open(async () => {
      const hash = vi.spyOn(bcrypt, 'hash')
      try {
        for (const id of ['t5-demo', 't5-disp']) {
          as(id)
          expect((await create({ grants: [{ siteId: 't5a', roleId: 'safety' }] })).status).toBe(403)
          expect((await reset('t5-disp')).status).toBe(403)
        }
        expect(hash).not.toHaveBeenCalled()
      } finally {
        hash.mockRestore()
      }
    }))

  it('penolakan yang bergantung keadaan: 409 dengan alasannya', () =>
    open(async () => {
      expect((await status('t5-dua', false)).error?.message).toBe(
        'Akun ini juga dipakai di site lain. Minta admin pusat yang mengubahnya.',
      )
      expect((await reset('t5-dua')).status).toBe(409)
      expect((await status('t5-admin-a', false)).status).toBe(409)
      expect((await reset('t5-demo')).status).toBe(409)
      as('t5-pusat')
      expect((await reset('t5-dev')).status).toBe(403)
      expect((await reset('t5-dua')).status).toBe(200)
    }))

  it('password sementara belum diganti: site baru dan role semua site ditolak 409, ganti role dan cabut boleh', () =>
    open(async () => {
      await conn`UPDATE core.account SET must_change_password = true WHERE id = 't5-disp'`
      as('t5-dev')
      const wider = [
        await grant('t5-disp', 't5b', { roleId: 'dispatcher', isActive: true }),
        await grant('t5-disp', 't5b', { roleId: 'dispatcher' }),
        await globalRole('t5-disp', 'central_admin'),
      ]
      for (const r of wider) {
        expect(r.status).toBe(409)
        expect(r.error?.message).toMatch(/^Password akun ini masih sementara/)
      }
      expect(await audits()).toHaveLength(0)
      expect(await access('t5-disp')).toHaveLength(1)

      expect((await grant('t5-disp', 't5a', { roleId: 'safety' })).status).toBe(200)
      expect((await grant('t5-disp', 't5a', { isActive: false })).status).toBe(200)
      expect((await grant('t5-disp', 't5a', { isActive: true })).status).toBe(200)
      // aturan ini per ubahan: panelnya tidak ikut terkunci
      expect((await list()).data.users.find((u: UserAdminRow) => u.id === 't5-disp').denied).toEqual({})

      await conn`UPDATE core.account SET must_change_password = false WHERE id = 't5-disp'`
      expect((await grant('t5-disp', 't5b', { roleId: 'dispatcher' })).status).toBe(200)
    }))

  it('username tidak valid 400; username sudah ada 409', () =>
    open(async () => {
      const grants = [{ siteId: 't5a', roleId: 'safety' }]
      for (const username of ['ab', 'budi s', 'a'.repeat(33), 'budi/x'])
        expect((await create({ username, grants })).status, username).toBe(400)
      // akun di site lain: tetap 409, tanpa menyebut site-nya
      const taken = await create({ username: 't5-lain', grants })
      expect([taken.status, taken.error?.code]).toEqual([409, 'USERNAME_TAKEN'])
      expect(taken.error?.message).not.toMatch(/t5b/i)
      expect(await audits()).toHaveLength(0)
    }))

  it('akun biasa tanpa satu pun akses ditolak 400', () =>
    open(async () => {
      expect((await create({ grants: [] })).status).toBe(400)
      as('t5-dev')
      expect((await create({ grants: [] })).status).toBe(400)
      const both = { globalRole: 'central_admin', grants: [{ siteId: 't5a', roleId: 'safety' }] }
      expect((await create(both)).status).toBe(400)
      const twice = [
        { siteId: 't5a', roleId: 'safety' },
        { siteId: 't5a', roleId: 'manager' },
      ]
      expect((await create({ grants: twice })).status).toBe(400)
      expect((await create({ globalRole: 'central_admin' })).status).toBe(201)
    }))

  it('cabut akses: baris tetap ada dengan is_active false', () =>
    open(async () => {
      const r = await grant('t5-disp', 't5a', { roleId: 'dispatcher', isActive: false })
      expect(r.data.user.grants).toEqual([{ siteId: 't5a', roleId: 'dispatcher', isActive: false }])
      expect([...(await access('t5-disp'))]).toEqual([
        { siteId: 't5a', roleId: 'dispatcher', isActive: false },
      ])
      // simpan ulang yang sama tidak menulis apa pun
      await grant('t5-disp', 't5a', { roleId: 'dispatcher', isActive: false })
      const [row, ...rest] = await audits()
      expect(rest).toEqual([])
      expect(row).toEqual({
        siteId: 't5a',
        actor: 't5-admin-a',
        action: 'user_access',
        entity: 'account',
        entityId: 't5-disp',
        data: {
          from: { roleId: 'dispatcher', isActive: true },
          to: { roleId: 'dispatcher', isActive: false },
        },
      })
    }))

  it('satu isian saja: yang tidak dikirim diambil dari baris yang berlaku, bukan dari layar pengirim', () =>
    open(async () => {
      // admin lain mencabut akses, lalu admin yang layarnya belum dimuat ulang cuma mengganti role
      await grant('t5-disp', 't5a', { isActive: false })
      const role = await grant('t5-disp', 't5a', { roleId: 'safety' })
      expect(role.data.user.grants).toEqual([{ siteId: 't5a', roleId: 'safety', isActive: false }])
      const on = await grant('t5-disp', 't5a', { isActive: true })
      expect(on.data.user.grants).toEqual([{ siteId: 't5a', roleId: 'safety', isActive: true }])
      expect((await audits()).map((a) => a.data)).toEqual([
        { from: { roleId: 'dispatcher', isActive: true }, to: { roleId: 'dispatcher', isActive: false } },
        { from: { roleId: 'dispatcher', isActive: false }, to: { roleId: 'safety', isActive: false } },
        { from: { roleId: 'safety', isActive: false }, to: { roleId: 'safety', isActive: true } },
      ])
    }))

  it('akses baru: role saja langsung aktif, tanpa role 400, body kosong 400', () =>
    open(async () => {
      as('t5-dev')
      expect((await grant('t5-disp', 't5b', { isActive: true })).status).toBe(400)
      expect((await grant('t5-disp', 't5a', {})).status).toBe(400)
      expect(await audits()).toHaveLength(0)
      const r = await grant('t5-disp', 't5b', { roleId: 'safety' })
      expect(r.data.user.grants).toContainEqual({ siteId: 't5b', roleId: 'safety', isActive: true })
    }))

  it('role developer, central_admin, atau tidak dikenal di grant: 400', () =>
    open(async () => {
      for (const roleId of ['developer', 'central_admin', 'c_tidakada']) {
        expect((await grant('t5-disp', 't5a', { roleId, isActive: true })).status, roleId).toBe(400)
        expect((await create({ grants: [{ siteId: 't5a', roleId }] })).status, roleId).toBe(400)
      }
      expect(await audits()).toHaveLength(0)
    }))

  it.each(['developer', 'central_admin'])(
    '%s dicabut: semua core.site punya baris is_active false, termasuk baris lama yang tadinya aktif',
    (role) =>
      open(async () => {
        as('t5-dev')
        expect((await globalRole('t5-disp', role)).data.user.globalRole).toBe(role)
        expect((await access('t5-disp'))[0]?.isActive).toBe(true)
        expect((await globalRole('t5-disp', null)).data.user.globalRole).toBeNull()
        const rows = await access('t5-disp')
        const sites = await conn`SELECT id FROM core.site ORDER BY id`
        expect(rows.map((r) => r.siteId)).toEqual(sites.map((s) => s.id))
        expect(rows.filter((r) => r.isActive)).toEqual([])
        expect(rows.find((r) => r.siteId === 't5b')?.roleId).toBe('dispatcher')
      }),
  )

  it('cabut role global dari akun yang tidak punya: akses site-nya tidak berubah', () =>
    open(async () => {
      as('t5-dev')
      expect((await globalRole('t5-disp', null)).status).toBe(200)
      expect((await access('t5-disp'))[0]?.isActive).toBe(true)
      expect(await audits()).toHaveLength(0)
    }))

  it('reset: password baru, wajib ganti, tanpa cache; akun nonaktif bisa diaktifkan lagi', () =>
    open(async () => {
      const r = await reset('t5-disp')
      expect([r.status, r.headers.get('cache-control')]).toEqual([200, 'no-store'])
      const saved = await account('t5-disp')
      expect(saved?.mustChangePassword).toBe(true)
      expect(await bcrypt.compare(r.data.temporaryPassword, saved?.passwordHash)).toBe(true)
      expect((await status('t5-disp', false)).data.user.isActive).toBe(false)
      expect((await status('t5-disp', true)).data.user.isActive).toBe(true)
    }))

  it('pelaku dibaca ulang di dalam transaksi: nonaktif 401, password baru direset 403', () =>
    open(async () => {
      await conn`UPDATE core.account SET must_change_password = true WHERE id = 't5-pusat'`
      await expect(service.setStatus('t5-pusat', 't5-disp', false)).rejects.toMatchObject({
        code: 'PASSWORD_CHANGE_REQUIRED',
      })
      await conn`UPDATE core.account SET is_active = false WHERE id = 't5-pusat'`
      await expect(service.setStatus('t5-pusat', 't5-disp', false)).rejects.toMatchObject({ status: 401 })
      expect((await account('t5-disp'))?.isActive).toBe(true)
    }))

  it('audit gagal ditulis: perubahan akun ikut batal', () =>
    open(async () => {
      as('t5-dev')
      const before = [await account('t5-disp'), await access('t5-disp')]
      auditFails = true
      try {
        for (const [name, write] of EVERY_WRITE) expect((await write()).status, name).toBe(500)
      } finally {
        auditFails = false
      }
      expect([await account('t5-disp'), await access('t5-disp')]).toEqual(before)
      expect(await account('t5-baru')).toBeUndefined()
    }))

  it('semua baris audit tidak memuat password sementara atau "$2"', () =>
    open(async () => {
      as('t5-dev')
      const made = await create({ title: 'Safety', grants: [{ siteId: 't5a', roleId: 'safety' }] })
      const again = await reset('t5-baru')
      // orangnya sudah mengganti password: sebelum itu aksesnya tidak bisa ditambah
      await conn`UPDATE core.account SET must_change_password = false WHERE id = 't5-baru'`
      await grant('t5-baru', 't5b', { roleId: 'manager', isActive: true })
      await status('t5-baru', false)
      await globalRole('t5-baru', 'central_admin')
      const rows = await audits()
      expect(rows.map((r) => [r.action, r.siteId, r.data])).toEqual([
        [
          'user_create',
          null,
          {
            fullName: 'Baru',
            title: 'Safety',
            globalRole: null,
            grants: [{ siteId: 't5a', roleId: 'safety' }],
          },
        ],
        ['user_password_reset', null, {}],
        ['user_access', 't5b', { from: null, to: { roleId: 'manager', isActive: true } }],
        ['user_status', null, { from: true, to: false }],
        ['user_global_role', null, { from: null, to: 'central_admin' }],
      ])
      const text = JSON.stringify(rows)
      for (const secret of [made.data.temporaryPassword, again.data.temporaryPassword, '$2'])
        expect(text).not.toContain(secret)
    }))

  // butuh dua transaksi yang sungguh di-commit, jadi di database sekali pakai dengan migrasi core yang asli
  it('dua developer saling menonaktifkan bersamaan: satu berhasil, satu 401, tepat satu masih aktif', async () => {
    const name = `fms_tes_pengguna_${process.pid}`
    const root = createDb(adminDbUrl('postgres'), { max: 1 })
    await root.unsafe(`CREATE DATABASE ${name}`)
    const admin = createDb(adminDbUrl(name), { max: 1 })
    const pool = createDb(coreDbUrl({ ...process.env, FMS_DB_NAME: name }), { max: 2 })
    try {
      await admin.unsafe('CREATE SCHEMA core; SET search_path = core, public')
      const dir = new URL('../../../../../../infra/db/core/', import.meta.url)
      for (const f of readdirSync(dir).sort())
        await admin.unsafe(readFileSync(new URL(f, dir), 'utf8').split('-- migrate:down')[0] ?? '')
      await admin`INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES
        ('t5-dev-a', 'A', 'x', 'developer'), ('t5-dev-b', 'B', 'x', 'developer')`
      conn = pool
      // kunci dipegang dulu sampai dua-duanya mengantre, jadi keduanya pasti bersamaan
      let both: Promise<PromiseSettledResult<unknown>[]> | undefined
      await admin.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext('fms.core.accounts'))`
        both = Promise.allSettled([
          service.setStatus('t5-dev-a', 't5-dev-b', false),
          service.setStatus('t5-dev-b', 't5-dev-a', false),
        ])
        await vi.waitFor(async () => {
          const [w] = await tx`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory'
            AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = ${name})`
          expect(w?.n).toBe(2)
        }, 5_000)
      })
      const done = (await both) ?? []
      expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected'])
      expect(done.find((d) => d.status === 'rejected')).toMatchObject({ reason: { status: 401 } })
      expect(await admin`SELECT id FROM core.account WHERE is_active`).toHaveLength(1)
      expect(await admin`SELECT id FROM core.audit_log`).toHaveLength(1)
    } finally {
      await Promise.all([pool.end({ timeout: 5 }), admin.end({ timeout: 5 })])
      await root.unsafe(`DROP DATABASE ${name} WITH (FORCE)`)
      await root.end({ timeout: 5 })
    }
  })
})

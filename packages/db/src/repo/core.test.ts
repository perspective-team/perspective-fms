// Tes integrasi: butuh database lokal dengan schema core. Semua data uji di dalam withCoreRollback.
import { describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withCoreRollback } from '../test-db'
import { findAccount, insertCoreAudit, listGrants, listQuickLogins, listSites } from './core'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const addAccount = (sql: Db, id: string, globalRole: string | null = null) =>
  sql`INSERT INTO core.account (id, full_name, password_hash, global_role)
      VALUES (${id}, 'Akun Uji', 'hash-uji', ${globalRole})`

/** Dua site aktif (z1, z2) dan satu nonaktif (z3), urut paling belakang. */
async function addSites(sql: Db) {
  await sql`INSERT INTO core.site (id, name, redis_db, sort, is_active) VALUES
    ('z1', 'Uji 1', 13, 101, true), ('z2', 'Uji 2', 14, 102, true), ('z3', 'Uji 3', 15, 103, false)`
}

describe.skipIf(skip)('repo core', () => {
  it('listSites: urut sort, kolom camelCase', async () => {
    await withCoreRollback(async (sql) => {
      await addSites(sql)
      const sites = await listSites(sql)
      expect(sites.slice(-3).map((s) => s.id)).toEqual(['z1', 'z2', 'z3'])
      expect(sites.at(-1)).toEqual({ id: 'z3', name: 'Uji 3', redisDb: 15, sort: 103, isActive: false })
    })
  })

  it('findAccount: ada dengan passwordHash dan globalRole, tidak ada = null', async () => {
    await withCoreRollback(async (sql) => {
      await addAccount(sql, 'uji-pusat', 'central_admin')
      expect(await findAccount(sql, 'uji-pusat')).toEqual({
        id: 'uji-pusat',
        fullName: 'Akun Uji',
        title: null,
        isActive: true,
        globalRole: 'central_admin',
        isDemo: false,
        mustChangePassword: false,
        passwordHash: 'hash-uji',
      })
      expect(await findAccount(sql, 'uji-tidak-ada')).toBeNull()
    })
  })

  it('listGrants user biasa: baris miliknya, isActive false kalau baris atau site-nya nonaktif', async () => {
    await withCoreRollback(async (sql) => {
      await addSites(sql)
      await addAccount(sql, 'uji-biasa')
      expect(await listGrants(sql, 'uji-biasa')).toEqual([])
      // role urut id, sama dengan urutan kunci tes hak akses: urutan lain = deadlock
      await sql`INSERT INTO core.account_site (account_id, site_id, role_id, is_active) VALUES
        ('uji-biasa', 'z1', 'admin', true), ('uji-biasa', 'z2', 'manager', false), ('uji-biasa', 'z3', 'safety', true)`
      expect(await listGrants(sql, 'uji-biasa')).toEqual([
        { siteId: 'z1', roleId: 'admin', baseRole: 'admin', isActive: true },
        { siteId: 'z2', roleId: 'manager', baseRole: 'manager', isActive: false },
        { siteId: 'z3', roleId: 'safety', baseRole: 'safety', isActive: false },
      ])
    })
  })

  it.each([
    ['developer', 'developer'],
    ['central_admin', 'admin'],
  ])(
    'listGrants %s: semua site aktif tanpa baris account_site, roleId = globalRole',
    async (role, baseRole) => {
      await withCoreRollback(async (sql) => {
        await addSites(sql)
        await addAccount(sql, 'uji-global', role)
        const grants = await listGrants(sql, 'uji-global')
        const active = (await listSites(sql)).filter((s) => s.isActive)
        expect(grants).toEqual(active.map((s) => ({ siteId: s.id, roleId: role, baseRole, isActive: true })))
        expect(grants.map((g) => g.siteId)).toEqual(expect.arrayContaining(['z1', 'z2']))
      })
    },
  )

  it('listQuickLogins: cuma akun demo yang aktif', async () => {
    await withCoreRollback(async (sql) => {
      await sql`INSERT INTO core.account (id, full_name, title, password_hash, is_active, is_demo) VALUES
        ('uji-demo', 'Demo', 'Dispatcher', 'x', true, true), ('uji-demo-mati', 'Mati', NULL, 'x', false, true),
        ('uji-asli', 'Asli', NULL, 'x', true, false)`
      expect((await listQuickLogins(sql)).filter((u) => u.id.startsWith('uji-'))).toEqual([
        { id: 'uji-demo', fullName: 'Demo', title: 'Dispatcher' },
      ])
    })
  })

  it('insertCoreAudit menyimpan site_id null dan data', async () => {
    await withCoreRollback(async (sql) => {
      await insertCoreAudit(sql, { siteId: null, actor: null, action: 'uji', data: { alasanUji: 'x' } })
      const rows =
        await sql`SELECT site_id, actor, entity, entity_id, data FROM core.audit_log WHERE action = 'uji'`
      expect([...rows]).toEqual([
        { siteId: null, actor: null, entity: null, entityId: null, data: { alasanUji: 'x' } },
      ])
    })
  })
})

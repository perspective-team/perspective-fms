// Tes integrasi: butuh database lokal dengan schema core. Semua data uji di dalam withCoreRollback.
import { masterFiles, type UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withCoreRollback } from '../test-db'
import { seedAccounts } from './accounts'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const USERS: UsersFile = {
  ...masterFiles.users(),
  password_demo: 'demo-uji',
  users: [
    { username: 'uji.demo', name: 'Demo Uji', role: 'manager', title: 'Site Manager' },
    {
      username: 'uji.dev',
      name: 'Dev Uji',
      role: 'developer',
      title: 'Developer',
      password_env: 'UJI_PASSWORD',
    },
  ],
}
const ENV = { UJI_PASSWORD: 'rahasia-panjang-1' }

const addSites = (sql: Db) => sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES
  ('z1', 'Uji 1', 13, 101), ('z2', 'Uji 2', 14, 102)`

const accounts = async (sql: Db) => [
  ...(await sql<{ id: string; passwordHash: string }[]>`
    SELECT id, full_name, title, is_active, global_role, is_demo, password_hash
    FROM core.account WHERE id LIKE 'uji.%' ORDER BY id`),
]
const grants = async (sql: Db) => [
  ...(await sql`SELECT account_id, site_id, role_id, is_active FROM core.account_site
    WHERE account_id LIKE 'uji.%' ORDER BY account_id, site_id`),
]

describe.skipIf(skip)('seedAccounts (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('akun demo: is_demo dan baris di site itu; developer: global_role tanpa baris site', () =>
    withCoreRollback(async (sql) => {
      await addSites(sql)
      expect(await seedAccounts(sql, 'z1', USERS, ENV)).toEqual({ created: 2, skipped: [] })
      const [demo, dev] = await accounts(sql)
      expect(demo).toMatchObject({ fullName: 'Demo Uji', isActive: true, globalRole: null, isDemo: true })
      expect(dev).toMatchObject({ fullName: 'Dev Uji', globalRole: 'developer', isDemo: false })
      expect(await bcrypt.compare('demo-uji', demo?.passwordHash ?? '')).toBe(true)
      expect(await bcrypt.compare(ENV.UJI_PASSWORD, dev?.passwordHash ?? '')).toBe(true)
      expect(await grants(sql)).toEqual([
        { accountId: 'uji.demo', siteId: 'z1', roleId: 'manager', isActive: true },
      ])
    }))

  it('password_env kosong: akun dilewati dengan alasan', () =>
    withCoreRollback(async (sql) => {
      await addSites(sql)
      const r = await seedAccounts(sql, 'z1', USERS, {})
      expect(r).toEqual({
        created: 1,
        skipped: [{ username: 'uji.dev', reason: 'UJI_PASSWORD kosong di .env' }],
      })
      // akunnya sudah ada: tidak ada yang perlu diisi
      await seedAccounts(sql, 'z1', USERS, ENV)
      expect((await seedAccounts(sql, 'z1', USERS, {})).skipped).toEqual([])
    }))

  it('dijalankan dua kali: password_hash, full_name, dan akses yang dicabut tidak berubah', () =>
    withCoreRollback(async (sql) => {
      await addSites(sql)
      await seedAccounts(sql, 'z1', USERS, ENV)
      await sql`UPDATE core.account SET password_hash = 'milik-sendiri', full_name = 'Nama Baru' WHERE id LIKE 'uji.%'`
      await sql`UPDATE core.account_site SET is_active = false WHERE account_id = 'uji.demo'`
      const before = [await accounts(sql), await grants(sql)]
      expect((await seedAccounts(sql, 'z1', USERS, ENV)).created).toBe(0)
      expect([await accounts(sql), await grants(sql)]).toEqual(before)
    }))

  it('site kedua: akun demo yang sama dapat baris di site itu', () =>
    withCoreRollback(async (sql) => {
      await addSites(sql)
      await seedAccounts(sql, 'z1', USERS, ENV)
      expect((await seedAccounts(sql, 'z2', USERS, ENV)).created).toBe(0)
      expect((await grants(sql)).map((g) => g.siteId)).toEqual(['z1', 'z2'])
    }))

  it('username demo yang sudah jadi akun sungguhan tidak diberi akses ke site baru', () =>
    withCoreRollback(async (sql) => {
      await addSites(sql)
      await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES ('uji.demo', 'Orang Asli', 'hash')`
      await seedAccounts(sql, 'z2', USERS, ENV)
      expect(await grants(sql)).toEqual([])
      expect((await accounts(sql))[0]).toMatchObject({ fullName: 'Orang Asli', isDemo: false })
    }))
})

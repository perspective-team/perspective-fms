import type { UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { findAccount, listSites } from '../repo/core'
import { asRootDb, dbReady, withCoreRollback } from '../test-db'
import { addUser, checkNewPassword, selectSeedUsers } from './user'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const USERS: UsersFile['users'] = [
  { username: 'safety', name: 'Dewi', role: 'safety', title: 'Safety Officer' },
  {
    username: 'developer',
    name: 'Developer',
    role: 'developer',
    title: 'Developer sistem',
    quick_login: false,
    password_env: 'DEVELOPER_PASSWORD',
  },
]

describe('checkNewPassword', () => {
  it('kosong ditolak', () => {
    expect(checkNewPassword(undefined)).toMatch(/FMS_NEW_PASSWORD/)
    expect(checkNewPassword('')).toMatch(/FMS_NEW_PASSWORD/)
  })
  it('kurang dari 12 karakter ditolak', () => {
    expect(checkNewPassword('a'.repeat(11))).toMatch(/12/)
  })
  it('lebih dari 72 byte ditolak', () => {
    expect(checkNewPassword('a'.repeat(73))).toMatch(/72/)
  })
  it('12 karakter diterima', () => {
    expect(checkNewPassword('a'.repeat(12))).toBeNull()
  })
})

describe('selectSeedUsers', () => {
  it('developer dilewati kalau env kosong', () => {
    const r = selectSeedUsers(USERS, {})
    expect(r.create.map((c) => c.user.username)).toEqual(['safety'])
    expect(r.skipped).toHaveLength(1)
    expect(r.skipped[0]?.username).toBe('developer')
    expect(r.skipped[0]?.reason).toMatch(/DEVELOPER_PASSWORD/)
  })

  it('developer dilewati kalau password terlalu pendek', () => {
    const r = selectSeedUsers(USERS, { DEVELOPER_PASSWORD: '12345678' })
    expect(r.skipped.map((s) => s.username)).toEqual(['developer'])
  })

  it('developer dibuat dengan password env, user lain password demo', () => {
    const r = selectSeedUsers(USERS, { DEVELOPER_PASSWORD: 'abcdefghijklmn' })
    expect(r.skipped).toEqual([])
    expect(r.create).toEqual([
      { user: USERS[0], password: null },
      { user: USERS[1], password: 'abcdefghijklmn' },
    ])
  })
})

/** Dua site uji. `uji.lama` punya akses di z2. */
async function setup(sql: Db) {
  await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES
    ('z1', 'Uji 1', 13, 101), ('z2', 'Uji 2', 14, 102)`
  await sql`INSERT INTO core.account (id, full_name, password_hash, is_active, is_demo)
    VALUES ('uji.lama', 'Nama Lama', 'hash-lama', false, true)`
  await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.lama', 'z2', 'safety')`
}

const person = (username: string, role: string) => ({
  username,
  role,
  name: 'Akun Uji',
  title: null,
  password: 'rahasia-panjang-1',
})

const grants = async (sql: Db, id: string) => [
  ...(await sql`SELECT site_id, role_id, is_active FROM core.account_site WHERE account_id = ${id} ORDER BY site_id`),
]

describe.skipIf(skip)('addUser (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('user-add akun baru: aktif, bukan demo, satu baris di site itu, audit core actor cli tanpa password', () =>
    withCoreRollback(async (sql) => {
      await setup(sql)
      const p = { ...person(' Uji.Baru ', 'manager'), title: 'Manajer' }
      expect(await addUser(asRootDb(sql), 'z1', p)).toBe('created')
      const a = await findAccount(sql, 'uji.baru')
      expect(a).toMatchObject({
        fullName: 'Akun Uji',
        title: 'Manajer',
        isActive: true,
        isDemo: false,
        globalRole: null,
      })
      expect(await bcrypt.compare(p.password, a?.passwordHash ?? '')).toBe(true)
      expect(await grants(sql, 'uji.baru')).toEqual([{ siteId: 'z1', roleId: 'manager', isActive: true }])
      const audit = await sql`
        SELECT site_id, actor, action, entity, data FROM core.audit_log WHERE entity_id = 'uji.baru'`
      expect([...audit]).toEqual([
        {
          siteId: 'z1',
          actor: 'cli',
          action: 'user_add',
          entity: 'app_user',
          data: { role: 'manager', name: 'Akun Uji' },
        },
      ])
    }))

  it('user-add akun yang sudah ada di site lain: akses site lain tetap', () =>
    withCoreRollback(async (sql) => {
      await setup(sql)
      expect(await addUser(asRootDb(sql), 'z1', person('uji.lama', 'manager'))).toBe('updated')
      const a = await findAccount(sql, 'uji.lama')
      expect(a).toMatchObject({ fullName: 'Akun Uji', isActive: true, isDemo: false })
      expect(await bcrypt.compare('rahasia-panjang-1', a?.passwordHash ?? '')).toBe(true)
      expect(await grants(sql, 'uji.lama')).toEqual([
        { siteId: 'z1', roleId: 'manager', isActive: true },
        { siteId: 'z2', roleId: 'safety', isActive: true },
      ])
      const [audit] = await sql`SELECT action FROM core.audit_log WHERE entity_id = 'uji.lama'`
      expect(audit).toEqual({ action: 'user_update' })
    }))

  it.each(['developer', 'admin_pusat'])('user-add %s: global_role terisi, tanpa baris account_site', (role) =>
    withCoreRollback(async (sql) => {
      await setup(sql)
      await addUser(asRootDb(sql), 'z1', person('uji.global', role))
      expect(await findAccount(sql, 'uji.global')).toMatchObject({ globalRole: role, isDemo: false })
      expect(await grants(sql, 'uji.global')).toEqual([])
    }),
  )

  it.each(['developer', 'admin_pusat'])(
    '%s jadi manager: global_role null, baris nonaktif di site lain, aktif di site ini',
    (role) =>
      withCoreRollback(async (sql) => {
        await setup(sql)
        // punya akses z2 sebelum jadi global: akses lama itu tidak boleh hidup lagi
        await addUser(asRootDb(sql), 'z1', person('uji.lama', role))
        await addUser(asRootDb(sql), 'z1', person('uji.lama', 'manager'))
        expect((await findAccount(sql, 'uji.lama'))?.globalRole).toBeNull()
        const rows = await grants(sql, 'uji.lama')
        const sites = (await listSites(sql)).map((s) => s.id).sort()
        expect(rows).toEqual(sites.map((id) => ({ siteId: id, roleId: 'manager', isActive: id === 'z1' })))
      }),
  )

  it('site belum terdaftar ditolak', async () => {
    await expect(
      withCoreRollback((sql) => addUser(asRootDb(sql), 'zz', person('uji.site', 'manager'))),
    ).rejects.toThrow(/make site-add SITE=zz/)
  })

  it('role tidak dikenal ditolak', async () => {
    await expect(
      withCoreRollback((sql) => addUser(asRootDb(sql), 'z1', person('uji.role', 'superuser'))),
    ).rejects.toThrow(/Role superuser tidak dikenal/)
  })
})

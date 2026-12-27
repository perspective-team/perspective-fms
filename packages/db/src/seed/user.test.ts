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

/**
 * Dua site uji. `uji.lama`: akun sungguhan yang aktif, dengan akses di z2 (dan z1 kalau `at` menyebutnya).
 * Role dipakai urut id (dispatcher lalu manager): tes hak akses mengunci core.role urut id, urutan lain = deadlock.
 */
async function setup(
  sql: Db,
  { active = true, demo = false, at = ['z2'] }: { active?: boolean; demo?: boolean; at?: string[] } = {},
) {
  await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES
    ('z1', 'Uji 1', 13, 101), ('z2', 'Uji 2', 14, 102)`
  await sql`INSERT INTO core.account (id, full_name, password_hash, is_active, is_demo)
    VALUES ('uji.lama', 'Nama Lama', 'hash-lama', ${active}, ${demo})`
  for (const site of at)
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.lama', ${site}, 'dispatcher')`
}

const lastAudit = async (sql: Db, id: string) => {
  const [row] = await sql`SELECT site_id, action, data FROM core.audit_log WHERE entity_id = ${id}
    ORDER BY id DESC LIMIT 1`
  return row
}

const person = (username: string, role: string) => ({
  username,
  role,
  name: 'Akun Uji',
  title: null,
  password: 'rahasia-panjang-1',
  same: false,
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

  it.each([
    ['nonaktif', { active: false }, { reactivated: true }],
    ['demo', { demo: true }, {}],
  ])('akun %s: akses site lain dimatikan, cuma site ini yang aktif', (_label, state, extra) =>
    withCoreRollback(async (sql) => {
      await setup(sql, state)
      expect(await addUser(asRootDb(sql), 'z1', person('uji.lama', 'manager'))).toBe('updated')
      expect(await findAccount(sql, 'uji.lama')).toMatchObject({
        fullName: 'Akun Uji',
        isActive: true,
        isDemo: false,
      })
      expect(await grants(sql, 'uji.lama')).toEqual([
        { siteId: 'z1', roleId: 'manager', isActive: true },
        { siteId: 'z2', roleId: 'dispatcher', isActive: false },
      ])
      expect(await lastAudit(sql, 'uji.lama')).toEqual({
        siteId: null,
        action: 'user_update',
        data: { role: 'manager', name: 'Akun Uji', ...extra, site: 'z1', otherSites: ['z2'] },
      })
    }),
  )

  it.each(['manager', 'developer'])(
    'akun sungguhan yang aktif di site lain jadi %s: ditolak tanpa mengubah apa pun',
    (role) =>
      withCoreRollback(async (sql) => {
        await setup(sql, { at: ['z1', 'z2'] })
        const before = [await findAccount(sql, 'uji.lama'), await grants(sql, 'uji.lama')]
        const err = await addUser(asRootDb(sql), 'z1', person('uji.lama', role)).catch((e: Error) => e)
        expect(String(err)).toMatch(/uji\.lama.*di site z2\. .*--same.*make user-add \.\.\. SAME=1/)
        expect([await findAccount(sql, 'uji.lama'), await grants(sql, 'uji.lama')]).toEqual(before)
        expect(await lastAudit(sql, 'uji.lama')).toBeUndefined()
      }),
  )

  it('orang yang sama (same): nama dan password berubah, akses site lain tetap', () =>
    withCoreRollback(async (sql) => {
      await setup(sql)
      const p = { ...person('uji.lama', 'manager'), same: true }
      expect(await addUser(asRootDb(sql), 'z1', p)).toBe('updated')
      const a = await findAccount(sql, 'uji.lama')
      expect(a?.fullName).toBe('Akun Uji')
      expect(await bcrypt.compare(p.password, a?.passwordHash ?? '')).toBe(true)
      expect(await grants(sql, 'uji.lama')).toEqual([
        { siteId: 'z1', roleId: 'manager', isActive: true },
        { siteId: 'z2', roleId: 'dispatcher', isActive: true },
      ])
      expect(await lastAudit(sql, 'uji.lama')).toEqual({
        siteId: null,
        action: 'user_update',
        data: { role: 'manager', name: 'Akun Uji', site: 'z1', otherSites: ['z2'] },
      })
    }))

  it('ganti password di satu-satunya site: tanpa same, akses yang sudah dicabut di site lain tetap mati', () =>
    withCoreRollback(async (sql) => {
      await setup(sql, { at: ['z1', 'z2'] })
      await sql`UPDATE core.account_site SET is_active = false WHERE account_id = 'uji.lama' AND site_id = 'z2'`
      const p = person('uji.lama', 'dispatcher')
      await addUser(asRootDb(sql), 'z1', p)
      const a = await findAccount(sql, 'uji.lama')
      expect(await bcrypt.compare(p.password, a?.passwordHash ?? '')).toBe(true)
      expect((await grants(sql, 'uji.lama')).map((g) => g.isActive)).toEqual([true, false])
      expect(await lastAudit(sql, 'uji.lama')).toEqual({
        siteId: 'z1',
        action: 'user_update',
        data: { role: 'dispatcher', name: 'Akun Uji' },
      })
    }))

  it.each(['developer', 'central_admin'])(
    'user-add %s: global_role terisi, tanpa baris account_site, ganti password tanpa same',
    (role) =>
      withCoreRollback(async (sql) => {
        await setup(sql)
        await addUser(asRootDb(sql), 'z1', person('uji.global', role))
        expect(await findAccount(sql, 'uji.global')).toMatchObject({ globalRole: role, isDemo: false })
        const p = { ...person('uji.global', role), password: 'rahasia-panjang-2' }
        expect(await addUser(asRootDb(sql), 'z1', p)).toBe('updated')
        const a = await findAccount(sql, 'uji.global')
        expect(a?.globalRole).toBe(role)
        expect(await bcrypt.compare(p.password, a?.passwordHash ?? '')).toBe(true)
        expect(await grants(sql, 'uji.global')).toEqual([])
        expect(await lastAudit(sql, 'uji.global')).toEqual({
          siteId: null,
          action: 'user_update',
          data: { role, name: 'Akun Uji' },
        })
      }),
  )

  it.each(['developer', 'central_admin'])(
    '%s jadi manager: global_role null, baris nonaktif di site lain, aktif di site ini',
    (role) =>
      withCoreRollback(async (sql) => {
        await setup(sql)
        // punya akses z2 sebelum jadi global: akses lama itu tidak boleh hidup lagi
        await addUser(asRootDb(sql), 'z1', { ...person('uji.lama', role), same: true })
        expect(await lastAudit(sql, 'uji.lama')).toMatchObject({
          siteId: null,
          data: { role, name: 'Akun Uji', previousGlobalRole: null },
        })
        await addUser(asRootDb(sql), 'z1', person('uji.lama', 'manager'))
        expect((await findAccount(sql, 'uji.lama'))?.globalRole).toBeNull()
        const rows = await grants(sql, 'uji.lama')
        const sites = (await listSites(sql)).map((s) => s.id).sort()
        expect(rows).toEqual(sites.map((id) => ({ siteId: id, roleId: 'manager', isActive: id === 'z1' })))
        expect(await lastAudit(sql, 'uji.lama')).toEqual({
          siteId: null,
          action: 'user_update',
          data: { role: 'manager', name: 'Akun Uji', previousGlobalRole: role },
        })
      }),
  )

  it('password dari operator bukan password sementara: must_change_password jadi false', () =>
    withCoreRollback(async (sql) => {
      await setup(sql)
      await sql`UPDATE core.account SET must_change_password = true WHERE id = 'uji.lama'`
      await addUser(asRootDb(sql), 'z1', { ...person('uji.lama', 'manager'), same: true })
      expect((await findAccount(sql, 'uji.lama'))?.mustChangePassword).toBe(false)
    }))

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

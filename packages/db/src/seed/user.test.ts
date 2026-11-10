import type { UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { beforeAll, describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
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

describe.skipIf(skip)('addUser (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('username dirapikan, dibuat lalu diperbarui', async () => {
    const r = await withRollback(async (sql) => {
      const p = {
        username: ' QA.Dev ',
        role: 'developer',
        name: 'QA Dev',
        title: null,
        password: 'rahasia-panjang-1',
      }
      const first = await addUser(sql, p)
      const [row] = await sql<{ id: string; role: string; passwordHash: string; isActive: boolean }[]>`
        SELECT id, role, password_hash, is_active FROM app_user WHERE id = 'qa.dev'`
      const second = await addUser(sql, { ...p, password: 'rahasia-panjang-2' })
      const [audit] = await sql<{ action: string; actor: string }[]>`
        SELECT action, actor FROM audit_log WHERE entity_id = 'qa.dev' ORDER BY id DESC LIMIT 1`
      return { first, second, row, audit }
    })
    expect(r.first).toBe('created')
    expect(r.second).toBe('updated')
    expect(r.row?.role).toBe('developer')
    expect(r.row?.isActive).toBe(true)
    expect(await bcrypt.compare('rahasia-panjang-1', r.row?.passwordHash ?? '')).toBe(true)
    expect(r.audit).toEqual({ action: 'user_update', actor: 'cli' })
  })

  it('role tidak dikenal ditolak', async () => {
    await expect(
      withRollback((sql) =>
        addUser(sql, {
          username: 'qa.role',
          role: 'superuser',
          name: 'QA',
          title: null,
          password: 'x'.repeat(12),
        }),
      ),
    ).rejects.toThrow(/Role superuser tidak dikenal/)
  })
})

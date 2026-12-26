// Tes API hak akses: simpan, cek versi, validasi, riwayat. Redis, publish, dan cache di-mock;
// DB lokal lewat withCoreRollback (butuh `make site-add SITE=bka`). `begin` jadi savepoint.
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import { KEYS } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))

vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('@/server/core-db', () => import('@/server/test-db-mock'))

const redisMock = { status: 'ready', incr: vi.fn(async () => 1), get: vi.fn(async () => null) }
// cuma coreRedis: versi hak akses satu untuk semua site
vi.mock('@/server/redis', () => ({ coreRedis: () => redisMock }))

const publishUiAll = vi.fn(async () => {})
vi.mock('@/server/ops', () => ({ publishUiAll }))

const invalidateRoleAccess = vi.fn()
vi.mock('@/server/auth/access', () => ({ invalidateRoleAccess, getRoleAccess: vi.fn() }))

// titik sela: menulis di tengah get(), sesudah data dibaca atau sebelum versi dibaca
let duringGet: (() => Promise<unknown>) | null = null
vi.mock('./access.repository', async (orig) => {
  const real = await orig<typeof import('./access.repository')>()
  return {
    ...real,
    userCounts: async () => {
      const hook = duringGet
      duringGet = null
      await hook?.()
      return real.userCounts()
    },
  }
})

const service = await import('./access.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const SAFETY = [
  'live',
  'units',
  'alerts',
  'attendance',
  'operators',
  'cameras',
  'chat',
  'safety',
  'playback',
  'reports',
] as const

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withCoreRollback(async (sql) => {
    // pelaku simpan harus ada di core (FK updated_by, nama di riwayat), di-seed atau belum
    await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES ('admin', 'Admin Sistem', 'x')
              ON CONFLICT (id) DO NOTHING`
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

async function safetyKeys(sql: Db): Promise<string[]> {
  const rows = await sql<{ accessKey: string }[]>`
    SELECT access_key FROM core.role_access WHERE role_id = 'safety' ORDER BY access_key`
  return rows.map((r) => r.accessKey)
}

async function auditCount(sql: Db): Promise<number> {
  const [r] = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM core.audit_log WHERE action = 'access_update'`
  return r?.n ?? 0
}

beforeEach(() => {
  duringGet = null
  redisMock.incr.mockClear()
  publishUiAll.mockClear()
  invalidateRoleAccess.mockClear()
})

describe.skipIf(skip)('hak akses (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it('simpan role: versi naik di coreRedis, event access ke semua site', async () => {
    await open(async (sql) => {
      const before = await service.get(true)
      const after = await service.save(
        { version: before.version, roles: [{ id: 'safety', keys: [...SAFETY, 'fuel'], homeKey: 'live' }] },
        'admin',
      )
      expect(await safetyKeys(sql)).toContain('fuel')
      const [role] = await sql<
        { updatedBy: string | null }[]
      >`SELECT updated_by FROM core.role WHERE id = 'safety'`
      expect(role?.updatedBy).toBe('admin')
      const [audit] = await sql<{ siteId: string | null; action: string; data: { changes: unknown } }[]>`
        SELECT site_id, action, data FROM core.audit_log WHERE entity = 'role' ORDER BY id DESC LIMIT 1`
      expect(audit?.action).toBe('access_update')
      expect(audit?.siteId).toBeNull()
      expect(audit?.data.changes).toEqual([
        { roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' },
      ])
      expect(after.version).toBeGreaterThan(before.version)
      expect(after.roles.find((r) => r.id === 'safety')?.keys).toContain('fuel')
      expect(redisMock.incr).toHaveBeenCalledWith(KEYS.accessVersion)
      expect(publishUiAll).toHaveBeenCalledWith({ type: 'site_changed', data: { kind: 'access' } })
      expect(invalidateRoleAccess).toHaveBeenCalled()
    })
  })

  it('role buatan sendiri: tampil, bisa disimpan, namanya ikut riwayat', async () => {
    await open(async (sql) => {
      await sql`INSERT INTO core.role (id, name, sort, home_key, base_role)
                VALUES ('c_uji', 'Pengawas uji', 99, 'live', 'safety')`
      await sql`INSERT INTO core.role_access (role_id, access_key) VALUES ('c_uji', 'live'), ('c_uji', 'access')`
      const before = await service.get(true)
      // `access` di database tidak pernah berlaku untuk role buatan sendiri
      expect(before.roles.find((r) => r.id === 'c_uji')).toMatchObject({
        name: 'Pengawas uji',
        keys: ['live'],
      })
      const roles = [{ id: 'c_uji', keys: ['live' as const, 'fuel' as const], homeKey: 'live' as const }]
      await service.save({ version: before.version, roles }, 'admin')
      expect((await service.history())[0]?.changes).toMatchObject([
        { roleId: 'c_uji', roleName: 'Pengawas uji', added: ['fuel'] },
      ])
      const { version } = await service.get(true)
      await expect(
        service.save({ version, roles: [{ id: 'c_uji', keys: [], homeKey: 'live' }] }, 'admin'),
      ).rejects.toMatchObject({ status: 400, message: 'Pengawas uji: pilih minimal satu menu.' })
    })
  })

  it('versi lama ditolak', async () => {
    await open(async (sql) => {
      const before = await service.get(true)
      await sql`INSERT INTO core.audit_log (actor, action, entity, entity_id, data)
                VALUES ('admin', 'access_update', 'role', 'safety', '{"changes": []}')`
      const err = await service
        .save(
          { version: before.version, roles: [{ id: 'safety', keys: [...SAFETY, 'fuel'], homeKey: 'live' }] },
          'admin',
        )
        .catch((e: unknown) => e)
      expect(err).toMatchObject({ status: 409, code: 'ACCESS_STALE' })
      expect((err as Error).message).toContain('Admin Sistem')
      expect(await safetyKeys(sql)).not.toContain('fuel')
    })
  })

  it('simpan orang lain di tengah get(): versi yang dibawa versi lama, jadi simpan berikutnya 409', () =>
    open(async (sql) => {
      const before = await service.get(true)
      duringGet = () => sql`INSERT INTO core.audit_log (actor, action, entity, entity_id, data)
                            VALUES ('admin', 'access_update', 'role', 'safety', '{"changes": []}')`
      expect((await service.get(true)).version).toBe(before.version)
      expect((await service.get(true)).version).toBeGreaterThan(before.version)
    }))

  it('tidak valid', async () => {
    await open(async () => {
      const { version } = await service.get(true)
      const save = (roles: Parameters<typeof service.save>[0]['roles']) =>
        service.save({ version, roles }, 'admin').catch((e: unknown) => e)
      expect(await save([{ id: 'safety', keys: [], homeKey: 'live' }])).toMatchObject({
        status: 400,
        code: 'ACCESS_INVALID',
        message: 'Safety: pilih minimal satu menu.',
      })
      expect(await save([{ id: 'developer', keys: ['live'], homeKey: 'live' }])).toMatchObject({
        status: 400,
        code: 'ACCESS_INVALID',
      })
      // kunci `access` cuma untuk admin + developer
      const safety = (await service.get(true)).roles.find((r) => r.id === 'safety')?.keys ?? []
      expect(await save([{ id: 'safety', keys: [...safety, 'access'], homeKey: 'live' }])).toMatchObject({
        status: 400,
        code: 'ACCESS_INVALID',
      })
    })
  })

  it('tanpa perubahan', async () => {
    await open(async (sql) => {
      const before = await service.get(true)
      const n = await auditCount(sql)
      const after = await service.save(
        { version: before.version, roles: [{ id: 'safety', keys: [...SAFETY], homeKey: 'live' }] },
        'admin',
      )
      expect(await auditCount(sql)).toBe(n)
      expect(after.version).toBe(before.version)
      expect(redisMock.incr).not.toHaveBeenCalled()
    })
  })

  it('riwayat', async () => {
    await open(async () => {
      const { version } = await service.get(true)
      await service.save(
        { version, roles: [{ id: 'safety', keys: [...SAFETY, 'fuel'], homeKey: 'live' }] },
        'admin',
      )
      const h = await service.history()
      expect(h.length).toBeLessThanOrEqual(20)
      expect(h[0]?.changes).toEqual([
        { roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' },
      ])
      expect(h[0]?.by).toBe('Admin Sistem')
    })
  })

  const INPUT = {
    name: 'Pengawas uji',
    baseRole: 'safety' as const,
    keys: ['live' as const, 'units' as const],
    homeKey: 'units' as const,
  }
  const customOf = (d: Awaited<ReturnType<typeof service.get>>) => d.roles.find((r) => r.name === INPUT.name)
  async function created(input = INPUT): Promise<string> {
    const id = customOf(await service.createRole(input, 'admin'))?.id
    if (!id) throw new Error('role uji tidak dibuat')
    return id
  }
  const versionNow = async () => (await service.get(true)).version
  // cuma entity role: login dari tab lain bisa masuk di sela tes
  const lastAudit = async (sql: Db) =>
    (
      await sql`SELECT site_id, actor, action, entity, entity_id, data FROM core.audit_log
          WHERE entity = 'role' ORDER BY id DESC LIMIT 1`
    )[0]
  const roleRows = async (sql: Db, id: string) =>
    (
      await sql`SELECT (SELECT count(*)::int FROM core.role WHERE id = ${id}) AS role,
                       (SELECT count(*)::int FROM core.role_access WHERE role_id = ${id}) AS access`
    )[0]
  function expectAnnounced() {
    expect(invalidateRoleAccess).toHaveBeenCalledTimes(1)
    expect(redisMock.incr).toHaveBeenCalledExactlyOnceWith(KEYS.accessVersion)
    expect(publishUiAll).toHaveBeenCalledExactlyOnceWith({ type: 'site_changed', data: { kind: 'access' } })
  }

  it('canEdit mengikuti pemanggil', () =>
    open(async () => {
      expect((await service.get(false)).canEdit).toBe(false)
      expect((await service.get(true)).canEdit).toBe(true)
    }))

  it('buat role: id acak, menu dan role dasar tersimpan, paling kanan, audit role_create', () =>
    open(async (sql) => {
      const after = await service.createRole({ ...INPUT, keys: ['live', 'units', 'live'] }, 'admin')
      const role = after.roles.at(-1)
      expect(role?.id).toMatch(/^c_[0-9a-f]{8}$/)
      expect(role).toMatchObject({ ...INPUT, isBuiltin: false, fullAccess: false, userCount: 0 })
      expect(role).not.toHaveProperty('usedBy')
      expect(await lastAudit(sql)).toEqual({
        siteId: null,
        actor: 'admin',
        action: 'role_create',
        entity: 'role',
        entityId: role?.id,
        data: INPUT,
      })
      expectAnnounced()
    }))

  it.each(['access', 'activity'] as const)('menu %s ditolak 400 ACCESS_INVALID', (key) =>
    open(async () => {
      await expect(service.createRole({ ...INPUT, keys: ['units', key] }, 'admin')).rejects.toMatchObject({
        status: 400,
        code: 'ACCESS_INVALID',
      })
      expect(redisMock.incr).not.toHaveBeenCalled()
    }),
  )

  it('halaman awal di luar menu yang dicentang ditolak 400', () =>
    open(async () => {
      await expect(service.createRole({ ...INPUT, homeKey: 'fuel' }, 'admin')).rejects.toMatchObject({
        status: 400,
        message: 'Pengawas uji: halaman awal harus menu yang dicentang.',
      })
    }))

  it('nama sama, beda huruf besar: 409 ROLE_NAME_TAKEN saat membuat dan mengganti nama', () =>
    open(async () => {
      const id = await created()
      const taken = { status: 409, code: 'ROLE_NAME_TAKEN' }
      await expect(service.createRole({ ...INPUT, name: 'PENGAWAS UJI' }, 'admin')).rejects.toMatchObject(
        taken,
      )
      await service.createRole({ ...INPUT, name: 'Lain uji' }, 'admin')
      await expect(
        service.updateRole(
          id,
          { version: await versionNow(), name: 'lain UJI', baseRole: 'safety' },
          'admin',
        ),
      ).rejects.toMatchObject(taken)
    }))

  it.each(['MANAGER', 'manajemen', 'Management', 'central_admin', 'Central Admin', 'Operator', 'Owner'])(
    'nama role bawaan %s ditolak 409',
    (name) =>
      open(async () => {
        const id = await created()
        const taken = { status: 409, code: 'ROLE_NAME_TAKEN' }
        await expect(service.createRole({ ...INPUT, name }, 'admin')).rejects.toMatchObject(taken)
        await expect(
          service.updateRole(id, { version: 0, name, baseRole: 'safety' }, 'admin'),
        ).rejects.toMatchObject(taken)
      }),
  )

  it('ubah role: id dan menu tetap, audit role_update, tanpa perubahan tidak menulis', () =>
    open(async (sql) => {
      const id = await created()
      vi.clearAllMocks()
      const next = { name: 'Pengawas baru', baseRole: 'dispatcher' as const }
      const after = await service.updateRole(id, { version: await versionNow(), ...next }, 'admin')
      expect(after.roles.find((r) => r.id === id)).toMatchObject({ ...INPUT, ...next })
      expect(await lastAudit(sql)).toMatchObject({
        action: 'role_update',
        entityId: id,
        data: { ...INPUT, ...next, previousName: INPUT.name, previousBaseRole: INPUT.baseRole },
      })
      expect((await service.history())[0]).toMatchObject({
        action: 'role_update',
        roleName: next.name,
        roleEdit: { ...next, previousName: INPUT.name, previousBaseRole: INPUT.baseRole },
      })
      expectAnnounced()
      const again = await service.updateRole(id, { version: after.version, ...next }, 'admin')
      expect(again.version).toBe(after.version)
      expectAnnounced()
    }))

  it('role bawaan 400 ROLE_BUILTIN, role yang tidak ada 404', () =>
    open(async () => {
      const builtin = { status: 400, code: 'ROLE_BUILTIN' }
      await expect(service.deleteRole('safety', 'admin')).rejects.toMatchObject(builtin)
      await expect(
        service.updateRole('safety', { version: 0, name: 'Baru', baseRole: 'safety' }, 'admin'),
      ).rejects.toMatchObject(builtin)
      await expect(service.deleteRole('c_00000000', 'admin')).rejects.toMatchObject({ status: 404 })
    }))

  it('hapus role yang cuma dipakai akses nonaktif: 409 ROLE_IN_USE, role tetap ada', () =>
    open(async (sql) => {
      const id = await created()
      await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES ('uji.role', 'Uji', 'x')`
      await sql`INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
                VALUES ('uji.role', 'bka', ${id}, false)`
      vi.clearAllMocks()
      await expect(service.deleteRole(id, 'admin')).rejects.toMatchObject({
        status: 409,
        code: 'ROLE_IN_USE',
        message:
          'Role Pengawas uji masih dipakai 1 akun, termasuk akses yang nonaktif. Ganti role akun itu dulu di halaman Pengguna.',
      })
      expect(await roleRows(sql, id)).toEqual({ role: 1, access: 2 })
      expect((await lastAudit(sql))?.action).toBe('role_create')
      expect(redisMock.incr).not.toHaveBeenCalled()
      expect(customOf(await service.get(true))).toMatchObject({ userCount: 0 })
    }))

  it('hapus role yang tidak dipakai: barisnya hilang, audit dan riwayat tetap memuat nama', () =>
    open(async (sql) => {
      const id = await created()
      vi.clearAllMocks()
      const after = await service.deleteRole(id, 'admin')
      expect(customOf(after)).toBeUndefined()
      expect(await roleRows(sql, id)).toEqual({ role: 0, access: 0 })
      expect(await lastAudit(sql)).toMatchObject({ action: 'role_delete', entityId: id, data: INPUT })
      expectAnnounced()
      expect((await service.history()).slice(0, 2)).toMatchObject([
        { action: 'role_delete', roleName: INPUT.name, changes: [] },
        { action: 'role_create', roleName: INPUT.name, changes: [] },
      ])
    }))

  it('simpan dengan versi sebelum role lain dibuat: 409 ACCESS_STALE', () =>
    open(async () => {
      const { version } = await service.get(true)
      await created()
      await expect(
        service.save(
          { version, roles: [{ id: 'safety', keys: [...SAFETY, 'fuel'], homeKey: 'live' }] },
          'admin',
        ),
      ).rejects.toMatchObject({ status: 409, code: 'ACCESS_STALE' })
    }))

  it('ubah role dengan versi lama: 409 ACCESS_STALE, baris tidak berubah', () =>
    open(async (sql) => {
      const id = await created()
      const version = await versionNow()
      await service.updateRole(id, { version, name: 'Editor lain', baseRole: 'manager' }, 'admin')
      vi.clearAllMocks()
      await expect(
        service.updateRole(id, { version, name: 'Menimpa', baseRole: 'safety' }, 'admin'),
      ).rejects.toMatchObject({ status: 409, code: 'ACCESS_STALE' })
      const [row] = await sql`SELECT name, base_role FROM core.role WHERE id = ${id}`
      expect(row).toEqual({ name: 'Editor lain', baseRole: 'manager' })
      expect(redisMock.incr).not.toHaveBeenCalled()
    }))

  it('database menolak role dasar di luar daftar', () =>
    open(async (sql) => {
      await expect(
        sql`INSERT INTO core.role (id, name, sort, home_key, base_role) VALUES ('c_x', 'X uji', 99, 'live', 'admin')`,
      ).rejects.toMatchObject({ code: '23514' })
    }))
})

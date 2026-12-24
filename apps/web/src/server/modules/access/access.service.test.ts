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
      const before = await service.get()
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
        SELECT site_id, action, data FROM core.audit_log ORDER BY id DESC LIMIT 1`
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
      const before = await service.get()
      // `access` di database tidak pernah berlaku untuk role buatan sendiri
      expect(before.roles.at(-1)).toMatchObject({ id: 'c_uji', name: 'Pengawas uji', keys: ['live'] })
      const roles = [{ id: 'c_uji', keys: ['live' as const, 'fuel' as const], homeKey: 'live' as const }]
      await service.save({ version: before.version, roles }, 'admin')
      expect((await service.history())[0]?.changes).toMatchObject([
        { roleId: 'c_uji', roleName: 'Pengawas uji', added: ['fuel'] },
      ])
      const { version } = await service.get()
      await expect(
        service.save({ version, roles: [{ id: 'c_uji', keys: [], homeKey: 'live' }] }, 'admin'),
      ).rejects.toMatchObject({ status: 400, message: 'Pengawas uji: pilih minimal satu menu.' })
    })
  })

  it('versi lama ditolak', async () => {
    await open(async (sql) => {
      const before = await service.get()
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

  it('tidak valid', async () => {
    await open(async () => {
      const { version } = await service.get()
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
      const safety = (await service.get()).roles.find((r) => r.id === 'safety')?.keys ?? []
      expect(await save([{ id: 'safety', keys: [...safety, 'access'], homeKey: 'live' }])).toMatchObject({
        status: 400,
        code: 'ACCESS_INVALID',
      })
    })
  })

  it('tanpa perubahan', async () => {
    await open(async (sql) => {
      const before = await service.get()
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
      const { version } = await service.get()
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
})

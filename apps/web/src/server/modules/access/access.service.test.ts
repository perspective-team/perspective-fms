// Tes API hak akses: simpan, cek versi, validasi, riwayat. Redis, publish, dan cache di-mock;
// DB lokal lewat withRollback (butuh `make migrate && make seed`). `db().begin` jadi savepoint.
import type { Db, DbTx } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { KEYS } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return new Proxy(current, {
      get: (t, k, r) =>
        k === 'begin'
          ? (fn: (tx: Db) => Promise<unknown>) => (t as unknown as DbTx).savepoint(fn as never)
          : Reflect.get(t, k, r),
    })
  },
}))

const redisMock = { status: 'ready', incr: vi.fn(async () => 1), get: vi.fn(async () => null) }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const publishUi = vi.fn(async () => {})
vi.mock('@/server/ops', () => ({ publishUi, publishOps: vi.fn(async () => {}) }))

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
  return withRollback(async (sql) => {
    current = sql
    try {
      return await fn(sql)
    } finally {
      current = null
    }
  })
}

async function safetyKeys(sql: Db): Promise<string[]> {
  const rows = await sql<{ accessKey: string }[]>`
    SELECT access_key FROM role_access WHERE role_id = 'safety' ORDER BY access_key`
  return rows.map((r) => r.accessKey)
}

async function auditCount(sql: Db): Promise<number> {
  const [r] = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM audit_log WHERE action = 'access_update'`
  return r?.n ?? 0
}

beforeEach(() => {
  redisMock.incr.mockClear()
  publishUi.mockClear()
  invalidateRoleAccess.mockClear()
})

describe.skipIf(skip)('hak akses (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('simpan menambah BBM ke Safety', async () => {
    await open(async (sql) => {
      const before = await service.get()
      const after = await service.save(
        { version: before.version, roles: [{ id: 'safety', keys: [...SAFETY, 'fuel'], homeKey: 'live' }] },
        'admin',
      )
      expect(await safetyKeys(sql)).toContain('fuel')
      const [role] = await sql<
        { updatedBy: string | null }[]
      >`SELECT updated_by FROM role WHERE id = 'safety'`
      expect(role?.updatedBy).toBe('admin')
      const [audit] = await sql<{ action: string; data: { changes: unknown } }[]>`
        SELECT action, data FROM audit_log ORDER BY id DESC LIMIT 1`
      expect(audit?.action).toBe('access_update')
      expect(audit?.data.changes).toEqual([
        { roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' },
      ])
      expect(after.version).toBeGreaterThan(before.version)
      expect(after.roles.find((r) => r.id === 'safety')?.keys).toContain('fuel')
      expect(redisMock.incr).toHaveBeenCalledWith(KEYS.accessVersion)
      expect(publishUi).toHaveBeenCalledWith({ type: 'site_changed', data: { kind: 'access' } })
      expect(invalidateRoleAccess).toHaveBeenCalled()
    })
  })

  it('versi lama ditolak', async () => {
    await open(async (sql) => {
      const before = await service.get()
      await sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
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

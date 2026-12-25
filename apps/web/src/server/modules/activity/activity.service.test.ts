// Tes log aktivitas: gabungan audit_log site, core.audit_log, dan operator_session, filter, cari, batas baris, ringkasan,
// dan login gagal tercatat. DB lokal lewat withCoreRollback (butuh `make site-add SITE=bka`); Redis dimatikan (rate
// limit dilewati).
import type { Db } from '@fms/db'
import { dbReady, withCoreRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))

vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('@/server/core-db', () => import('@/server/test-db-mock'))
// site aktif di .env laptop bisa bukan bka
vi.mock('@/server/redis', () => ({ coreRedis: () => null }))
vi.mock('@/server/redis-ready', () => ({ readyRedis: () => null }))

const service = await import('./activity.service')
const { invalidateRoleAccess } = await import('@/server/auth/access')
const auth = await import('../auth/auth.service')
const { activityQuery } = await import('./activity.schema')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Hari jauh di depan supaya cuma baris tes yang masuk periode "Hari ini".
const NOW = new Date('2030-01-15T06:00:00Z')
const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000)

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withCoreRollback(async (sql) => {
    // akun yang dipakai tes harus ada di core dan punya akses ke bka, di-seed atau belum
    await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES ('admin', 'Admin Sistem', 'x')
              ON CONFLICT (id) DO NOTHING`
    await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('admin', 'bka', 'admin')
              ON CONFLICT DO NOTHING`
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

async function seed(sql: Db) {
  const [u] = await sql<{ id: string }[]>`SELECT id FROM unit ORDER BY id LIMIT 1`
  const [o] = await sql<{ id: string }[]>`SELECT id FROM operator ORDER BY id LIMIT 1`
  if (!u || !o) throw new Error('butuh seed unit dan operator (make site-add SITE=bka)')
  await sql`
    INSERT INTO core.audit_log (ts, actor, action, entity, entity_id, data) VALUES
      (${at(1)}, 'admin', 'login', 'app_user', 'admin', ${sql.json({ ip: '10.1.2.3', ua: 'Mozilla/5.0 Chrome/131.0' })}),
      (${at(3)}, NULL, 'login_failed', 'app_user', NULL, ${sql.json({ ip: '10.9.9.9', username: 'tamu', reason: 'unknown_user' })}),
      (${at(4)}, 'dispatcher', 'logout', 'app_user', 'dispatcher', ${sql.json({ ip: 'direct' })})`
  await sql`
    INSERT INTO audit_log (ts, actor, action, entity, entity_id, data) VALUES
      (${at(2)}, 'admin', 'fleet_update', 'fleet', 'F2', ${sql.json({ name: 'Fleet 100%' })})`
  await sql`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout)
    VALUES (${u.id}, ${o.id}, '2030-01-15', 'DS', ${at(5)}, ${at(0.5)}, 100.5, 108)`
  return { unitId: u.id, operatorId: o.id }
}

const query = (q: Record<string, unknown> = {}) => activityQuery.parse({ period: 'today', ...q })

describe.skipIf(skip)('log aktivitas', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it('menggabungkan login, perubahan data, login gagal, dan tablet, terbaru dulu', () =>
    open(async (sql) => {
      const { unitId, operatorId } = await seed(sql)
      const d = await service.activity(query(), NOW)
      expect(d.items.map((i) => i.kind)).toEqual([
        'tablet_out',
        'login',
        'change',
        'login_failed',
        'logout',
        'tablet_in',
      ])
      expect(d.total).toBe(6)
      const [tablet, login] = d.items
      expect(login?.actor).toMatchObject({ id: 'admin', role: 'admin' })
      expect(login?.ip).toBe('10.1.2.3')
      expect(login?.ua).toContain('Chrome')
      expect(tablet).toMatchObject({ action: 'tablet_logout', entityId: unitId })
      expect(tablet?.actor).toMatchObject({ id: operatorId, role: 'operator' })
      expect(tablet?.data).toMatchObject({ shift: 'DS', hm: 108 })
      expect(d.summary).toEqual({ logins: 1, failed: 1, users: 1, changes: 1, tablet: 1 })
      expect(d.users.some((u) => u.id === 'admin')).toBe(true)
    }))

  it('role buatan sendiri tampil dengan namanya', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.role (id, name, sort, home_key, base_role)
                VALUES ('c_uji_log', 'Pengawas uji', 99, 'live', 'safety')`
      await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES ('uji.custom', 'Uji', 'x')`
      await sql`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('uji.custom', 'bka', 'c_uji_log')`
      await sql`INSERT INTO core.audit_log (ts, actor, action) VALUES (${at(1)}, 'uji.custom', 'login')`
      invalidateRoleAccess()
      const d = await service.activity(query(), NOW)
      expect(d.items[0]?.actor).toMatchObject({ id: 'uji.custom', role: 'Pengawas uji' })
      invalidateRoleAccess()
    }))

  it('akun tanpa akses ke site ini: tetap bernama, bisa dicari, dan ada di filter Pengguna', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.account (id, full_name, password_hash) VALUES
        ('uji.lain', 'Uji Site Lain', 'x'), ('uji.dulu', 'Uji Pernah Akses', 'x'), ('uji.diam', 'Uji Diam', 'x')`
      await sql`INSERT INTO core.audit_log (ts, actor, action) VALUES (${at(1)}, 'uji.lain', 'login')`
      await sql`INSERT INTO audit_log (ts, actor, action) VALUES (${at(2)}, 'uji.dulu', 'fleet_update')`
      const d = await service.activity(query(), NOW)
      expect(d.items.map((i) => i.actor)).toEqual([
        { id: 'uji.lain', name: 'Uji Site Lain', role: null },
        { id: 'uji.dulu', name: 'Uji Pernah Akses', role: null },
      ])
      expect(d.users.filter((u) => ['uji.lain', 'uji.dulu', 'uji.diam'].includes(u.id))).toEqual([
        { id: 'uji.dulu', name: 'Uji Pernah Akses', role: null },
        { id: 'uji.lain', name: 'Uji Site Lain', role: null },
      ])
      const found = await service.activity(query({ q: 'site lain' }), NOW)
      expect(found.items.map((i) => i.actor?.id)).toEqual(['uji.lain'])
    }))

  it('filter jenis, pengguna, cari (% bukan wildcard), dan batas baris', () =>
    open(async (sql) => {
      await seed(sql)
      const kinds = async (q: Record<string, unknown>) =>
        (await service.activity(query(q), NOW)).items.map((i) => i.kind)
      expect(await kinds({ kind: 'auth' })).toEqual(['login', 'logout'])
      expect(await kinds({ kind: 'failed' })).toEqual(['login_failed'])
      expect(await kinds({ kind: 'change' })).toEqual(['change'])
      expect(await kinds({ kind: 'tablet' })).toEqual(['tablet_out', 'tablet_in'])
      expect(await kinds({ user: 'admin' })).toEqual(['login', 'change'])
      expect(await kinds({ q: '10.9.9' })).toEqual(['login_failed'])
      expect(await kinds({ q: 'tamu' })).toEqual(['login_failed'])
      expect(await kinds({ q: 'F2' })).toEqual(['change'])
      expect(await kinds({ q: '%' })).toEqual([])
      const limited = await service.activity(query({ limit: 2 }), NOW)
      expect(limited.items).toHaveLength(2)
      expect(limited.total).toBe(6)
      // ringkasan tetap seluruh periode walau difilter
      expect((await service.activity(query({ kind: 'failed' }), NOW)).summary.logins).toBe(1)
    }))

  it('log core milik site lain tidak tampil, log tanpa site tampil', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.audit_log (ts, site_id, action, entity_id) VALUES
        (${at(1)}, 'zz', 'access_update', 'lain'), (${at(2)}, NULL, 'access_update', 'semua')`
      const { items, total, summary } = await service.activity(query(), NOW)
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({ kind: 'change', entityId: 'semua', actor: null })
      expect(total).toBe(1)
      expect(summary.changes).toBe(1)
      await sql`INSERT INTO core.audit_log (ts, site_id, action, entity_id)
                VALUES (${at(3)}, 'bka', 'access_update', 'ini')`
      expect((await service.activity(query(), NOW)).items.map((i) => i.entityId)).toEqual(['semua', 'ini'])
    }))

  it('banjir login gagal tidak menggeser baris lain dari log', () =>
    open(async (sql) => {
      await sql`INSERT INTO core.audit_log (ts, action, entity_id) VALUES (${at(2)}, 'access_update', 'semua')`
      await sql`INSERT INTO core.audit_log (ts, action) SELECT ${at(1)}, 'login_failed' FROM generate_series(1, 20001)`
      const { items, summary } = await service.activity(query({ kind: 'change' }), NOW)
      expect(items.map((i) => i.entityId)).toEqual(['semua'])
      expect(summary).toMatchObject({ failed: 20000, changes: 1 })
    }))

  it('id baris site dan core dengan nomor sama tidak bentrok', () =>
    open(async (sql) => {
      await sql`INSERT INTO audit_log (id, ts, action) OVERRIDING SYSTEM VALUE VALUES (900000001, ${at(1)}, 'uji')`
      await sql`INSERT INTO core.audit_log (id, ts, action) OVERRIDING SYSTEM VALUE VALUES (900000001, ${at(1)}, 'uji')`
      const { items } = await service.activity(query(), NOW)
      expect(items).toHaveLength(2)
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    }))

  it('periode kosong: tanpa baris, ringkasan nol', () =>
    open(async () => {
      const d = await service.activity(query(), new Date('2031-06-01T06:00:00Z'))
      expect(d.items).toEqual([])
      expect(d.total).toBe(0)
      expect(d.summary).toEqual({ logins: 0, failed: 0, users: 0, changes: 0, tablet: 0 })
    }))

  it('login gagal tercatat dengan alasan, IP, dan browser; login berhasil menyimpan browser', () =>
    open(async (sql) => {
      const name = `zz-tes-${Date.now()}`
      await expect(
        auth.login({ username: name, password: 'salah' }, '10.7.7.7', 'curl/8'),
      ).rejects.toMatchObject({
        status: 401,
      })
      const [row] = await sql<{ actor: string | null; data: Record<string, unknown> }[]>`
        SELECT actor, data FROM core.audit_log WHERE action = 'login_failed' AND data->>'username' = ${name}`
      expect(row).toMatchObject({
        actor: null,
        data: { reason: 'unknown_user', ip: '10.7.7.7', ua: 'curl/8' },
      })

      await expect(auth.login({ username: 'admin', password: 'salah' }, '10.7.7.8')).rejects.toMatchObject({
        status: 401,
      })
      const [wrong] = await sql<{ actor: string | null; data: Record<string, unknown> }[]>`
        SELECT actor, data FROM core.audit_log WHERE action = 'login_failed' AND data->>'ip' = '10.7.7.8'`
      expect(wrong).toMatchObject({ actor: 'admin', data: { reason: 'wrong_password' } })

      const d = await service.activity(query({ kind: 'failed', q: name }))
      expect(d.items).toHaveLength(1)
      expect(d.items[0]).toMatchObject({ kind: 'login_failed', actor: null, ip: '10.7.7.7' })
    }))
})

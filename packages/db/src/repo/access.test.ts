// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make infra && make seed`).
// Semua di dalam withCoreRollback. Tabel temp `role` dan `role_access` menutupi tabel asli di transaksi ini,
// jadi blok default migrasi core bisa dijalankan ulang tanpa menyentuh data sungguhan.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { accessMapFromSeed, BUILTIN_ROLES, ROLE_NAMES } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withCoreRollback } from '../test-db'
import { loadAccessMap, loadRoles } from './access'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const MIGRATIONS = join(import.meta.dirname, '../../../../infra/db/core')

/** Blok `-- access-defaults:start` .. `-- access-defaults:end` dari semua migrasi core, urut nama file. */
function defaultBlocks(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .flatMap((f) => {
      const text = readFileSync(join(MIGRATIONS, f), 'utf8')
      return [...text.matchAll(/-- access-defaults:start\n([\s\S]*?)-- access-defaults:end/g)].map(
        (m) => m[1] as string,
      )
    })
}

async function shadowTables(sql: Db) {
  await sql`CREATE TEMP TABLE role (LIKE core.role INCLUDING ALL)`
  // blok lama masih memakai id admin_pusat, CHECK di DB cuma menerima id yang sekarang
  await sql`ALTER TABLE pg_temp.role DROP CONSTRAINT role_base_role_check`
  await sql`CREATE TEMP TABLE role_access (LIKE core.role_access INCLUDING ALL)`
  for (const b of defaultBlocks()) await sql.unsafe(b)
}

describe.skipIf(skip)('hak akses di DB', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('default migrasi core sama dengan users.json', async () => {
    expect(defaultBlocks().length).toBeGreaterThan(0)
    const { roles, map } = await withCoreRollback(async (sql) => {
      await shadowTables(sql)
      const roles = await sql`SELECT id, name, sort, base_role, is_builtin FROM role ORDER BY sort`
      return { roles: [...roles], map: await loadAccessMap(sql) }
    })
    expect(roles).toEqual(
      BUILTIN_ROLES.map((id, i) => ({
        id,
        name: ROLE_NAMES[id],
        sort: i + 1,
        baseRole: id === 'central_admin' ? 'admin' : id,
        isBuiltin: true,
      })),
    )
    expect(map).toEqual(accessMapFromSeed(masterFiles.users().role_access))
  })

  it('kunci tak dikenal diabaikan', async () => {
    const map = await withCoreRollback(async (sql) => {
      await shadowTables(sql)
      await sql`INSERT INTO role_access (role_id, access_key) VALUES ('safety', 'attendance_x')`
      return loadAccessMap(sql)
    })
    expect(map.safety?.keys).not.toContain('attendance_x')
    expect(map.safety?.keys).toContain('live')
  })

  it('role buatan sendiri ikut dimuat urut sort, role yang dihapus hilang', async () => {
    const map = await withCoreRollback(async (sql) => {
      await shadowTables(sql)
      await sql`INSERT INTO role (id, name, sort, home_key, base_role) VALUES ('c_1', 'Pengawas', 3, 'alerts', 'safety')`
      await sql`INSERT INTO role_access (role_id, access_key) VALUES ('c_1', 'live'), ('c_1', 'alerts')`
      await sql`DELETE FROM role_access WHERE role_id = 'manager'`
      await sql`DELETE FROM role WHERE id = 'manager'`
      return loadAccessMap(sql)
    })
    expect(Object.keys(map)).toEqual([
      'dispatcher',
      'safety',
      'c_1',
      'maintenance',
      'admin',
      'central_admin',
      'developer',
      'owner',
    ])
    expect(map.c_1).toEqual({ fullAccess: false, homeKey: 'alerts', keys: ['live', 'alerts'] })
    expect(map.manager).toBeUndefined()
  })

  it('loadRoles: role dasar dan penanda bawaan, urut sort', async () => {
    const roles = await withCoreRollback(async (sql) => {
      await sql`INSERT INTO core.role (id, name, sort, home_key, base_role)
                VALUES ('c_uji_db', 'Pengawas', 99, 'live', 'safety')`
      return loadRoles(sql)
    })
    const pick = (id: string) => roles.find((r) => r.id === id)
    expect(pick('central_admin')).toMatchObject({ baseRole: 'admin', isBuiltin: true })
    expect(pick('c_uji_db')).toEqual({
      id: 'c_uji_db',
      name: 'Pengawas',
      sort: 99,
      baseRole: 'safety',
      isBuiltin: false,
    })
    expect(roles.map((r) => r.sort)).toEqual(roles.map((r) => r.sort).sort((a, b) => a - b))
  })
})

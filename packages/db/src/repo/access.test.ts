// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make migrate && make seed`).
// Semua di dalam withRollback. Tabel temp `role` dan `role_access` menutupi tabel asli di transaksi ini,
// jadi blok default migration bisa dijalankan ulang tanpa menyentuh data sungguhan.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { roleSeedRows } from '../seed/access'
import { dbReady, withRollback } from '../test-db'
import { loadAccessMap } from './access'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const MIGRATIONS = join(import.meta.dirname, '../../../../infra/db/migrations')

/** Blok `-- access-defaults:start` .. `-- access-defaults:end` dari semua migration, urut nama file. */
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
  await sql`CREATE TEMP TABLE role (LIKE public.role INCLUDING ALL)`
  await sql`CREATE TEMP TABLE role_access (LIKE public.role_access INCLUDING ALL)`
}

describe.skipIf(skip)('hak akses di DB', () => {
  beforeAll(async () => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
    const ok = await withRollback(async (sql) => {
      const [r] = await sql<{ t: string | null }[]>`SELECT to_regclass('role')::text AS t`
      return r?.t !== null && r?.t !== undefined
    })
    if (!ok)
      throw new Error('Tabel role belum ada. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('default migration sama dengan seed', async () => {
    const users = masterFiles.users()
    const expected = roleSeedRows(users)
    const result = await withRollback(async (sql) => {
      await shadowTables(sql)
      const blocks = defaultBlocks()
      expect(blocks.length).toBeGreaterThan(0)
      for (const b of blocks) await sql.unsafe(b)
      const roles = await sql`SELECT id, name, sort, full_access, home_key FROM role ORDER BY sort`
      const access = await sql`SELECT role_id, access_key FROM role_access ORDER BY role_id, access_key`
      const map = await loadAccessMap(sql)
      return { roles: [...roles], access: [...access], map }
    })
    expect(result.roles).toEqual([...expected.roles].sort((a, b) => a.sort - b.sort))
    const byRoleKey = (a: { roleId: string; accessKey: string }, b: { roleId: string; accessKey: string }) =>
      a.roleId === b.roleId ? (a.accessKey < b.accessKey ? -1 : 1) : a.roleId < b.roleId ? -1 : 1
    expect(result.access).toEqual([...expected.access].sort(byRoleKey))
    expect(result.map).toEqual(accessMapFromSeed(users.role_access))
  })

  it('kunci tak dikenal diabaikan', async () => {
    const map = await withRollback(async (sql) => {
      await shadowTables(sql)
      for (const b of defaultBlocks()) await sql.unsafe(b)
      await sql`INSERT INTO role_access (role_id, access_key) VALUES ('safety', 'attendance_x')`
      return loadAccessMap(sql)
    })
    expect(map.safety.keys).not.toContain('attendance_x')
    expect(map.safety.keys).toContain('live')
  })
})

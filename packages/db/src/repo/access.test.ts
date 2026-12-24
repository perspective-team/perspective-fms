// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed (`make infra && make seed`).
// Semua di dalam withCoreRollback. Tabel temp `role` dan `role_access` menutupi tabel asli di transaksi ini,
// jadi blok default migrasi core bisa dijalankan ulang tanpa menyentuh data sungguhan.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { accessMapFromSeed, ROLE_NAMES, ROLES } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withCoreRollback } from '../test-db'
import { loadAccessMap } from './access'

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
      const roles = await sql`SELECT id, name, sort, base_role FROM role ORDER BY sort`
      return { roles: [...roles], map: await loadAccessMap(sql) }
    })
    expect(roles).toEqual(
      ROLES.map((id, i) => ({
        id,
        name: ROLE_NAMES[id],
        sort: i + 1,
        baseRole: id === 'admin_pusat' ? 'admin' : id,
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
    expect(map.safety.keys).not.toContain('attendance_x')
    expect(map.safety.keys).toContain('live')
  })
})

// Tes integrasi (DB lokal yang sudah dimigrasi dan di-seed). Semua data uji di dalam withRollback. Di CI tanpa skema,
// tes dilewati kalau `CI` di-set.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { loadRootEnv } from '@fms/shared/config'
import { describe, expect, it } from 'vitest'
import { cleanOrphans, recoverInterrupted } from './jobs'

loadRootEnv()
const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

async function insert(sql: Db, id: string, status: string): Promise<void> {
  await sql`INSERT INTO site_basemap (id, name, source_name, source_kind, source_bytes, parts_total, status, created_by)
            VALUES (${id}, 'tes', 'tes.pdf', 'pdf', 100, 1, ${status}, 'tes')`
}

describe.skipIf(skip)('mapconv jobs', () => {
  it('recoverInterrupted marks processing rows failed', async () => {
    await withRollback(async (sql) => {
      await insert(sql, 'BM-9001', 'processing')
      await insert(sql, 'BM-9002', 'queued')
      expect(await recoverInterrupted(sql)).toBeGreaterThanOrEqual(1)
      const rows = await sql<{ id: string; status: string; errorCode: string | null }[]>`
        SELECT id, status, error_code FROM site_basemap WHERE id IN ('BM-9001', 'BM-9002') ORDER BY id`
      expect(rows).toEqual([
        { id: 'BM-9001', status: 'failed', errorCode: 'INTERRUPTED' },
        { id: 'BM-9002', status: 'queued', errorCode: null },
      ])
    })
  })

  it('cleanOrphans deletes files without rows', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'site-maps-'))
    await mkdir(join(dir, 'tiles'))
    await mkdir(join(dir, 'uploads', 'BM-9003'), { recursive: true })
    const orphan = join(dir, 'tiles', 'BM-9999.mbtiles')
    const kept = join(dir, 'tiles', 'BM-9001.mbtiles')
    const keptParts = join(dir, 'uploads', 'BM-9003', 'part-1')
    for (const f of [orphan, kept, keptParts]) await writeFile(f, 'x')
    await withRollback(async (sql) => {
      await insert(sql, 'BM-9001', 'ready')
      await insert(sql, 'BM-9003', 'uploading')
      expect(await cleanOrphans(sql, dir)).toBe(1)
    })
    expect(existsSync(orphan)).toBe(false)
    expect(existsSync(kept)).toBe(true)
    expect(existsSync(keptParts)).toBe(true)
  })
})

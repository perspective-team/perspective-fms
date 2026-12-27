// Tes integrasi (DB lokal yang sudah dimigrasi dan di-seed). Semua data uji di dalam withRollback. Di CI tanpa skema,
// tes dilewati kalau `CI` di-set.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claimBasemap, type Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { channelsFor, STREAM_DATA_FIELD } from '@fms/shared'
import { loadRootEnv } from '@fms/shared/config'
import { createRedis, type Redis } from '@fms/shared/redis'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// GDAL tidak dipanggil: konversi palsu menulis file tile dan bisa menjalankan aksi di tengah (mis. hapus baris)
const fake = vi.hoisted(() => ({ during: null as null | (() => Promise<void>) }))
vi.mock('./convert', () => ({
  convert: async (_src: string, out: string) => {
    const { writeFile: write } = await import('node:fs/promises')
    await write(out, 'tiles')
    await fake.during?.()
    return { bounds: [116.8, -0.7, 116.9, -0.6], minZoom: 12, maxZoom: 18, bytes: 5 }
  },
}))

const { cleanOrphans, consumeStep, ensureGroup, processJob, recoverInterrupted, sweepQueue } = await import(
  './jobs'
)

loadRootEnv()
const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

async function insert(sql: Db, id: string, status: string, createdAt = new Date()): Promise<void> {
  await sql`INSERT INTO site_basemap (id, name, source_name, source_kind, source_bytes, parts_total, status, created_by,
                                      created_at)
            VALUES (${id}, 'tes', 'tes.pdf', 'pdf', 100, 1, ${status}, 'tes', ${createdAt})`
}

/** Folder peta sementara + konteks job; redis palsu mencatat event UI. */
async function jobCtx() {
  const dir = await mkdtemp(join(tmpdir(), 'site-maps-'))
  for (const sub of ['uploads', 'tiles', 'tmp']) await mkdir(join(dir, sub))
  const events: string[] = []
  const redis = {
    publish: async (ch: string, msg: string) => {
      expect(ch).toBe('bka:ui:events')
      events.push(msg)
      return 1
    },
  } as unknown as Redis
  const log = { info: () => {}, warn: () => {} }
  return { dir, events, ctx: { dir, redis, channels: channelsFor('bka'), log } }
}

const statusOf = async (sql: Db, id: string) =>
  (
    await sql<{ status: string; errorCode: string | null }[]>`
    SELECT status, error_code FROM site_basemap WHERE id = ${id}`
  )[0]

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

  it('claimBasemap retakes a processing row left by a failed attempt, skips finished rows', async () => {
    await withRollback(async (sql) => {
      await insert(sql, 'BM-9004', 'processing')
      await insert(sql, 'BM-9005', 'ready')
      expect(await claimBasemap(sql, 'BM-9004')).toEqual({ sourceKind: 'pdf' })
      expect(await claimBasemap(sql, 'BM-9005')).toBeNull()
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

  it('row queued with no stream entry gets processed', async () => {
    const { dir, events, ctx } = await jobCtx()
    await writeFile(join(dir, 'uploads', 'BM-9011.pdf'), '%PDF-1.7')
    await withRollback(async (sql) => {
      // paling lama, supaya dipilih duluan walau DB lokal punya antrean lain
      await insert(sql, 'BM-9011', 'queued', new Date('2000-01-01T00:00:00Z'))
      expect(await sweepQueue(sql, ctx)).toBe(true)
      expect(await statusOf(sql, 'BM-9011')).toEqual({ status: 'ready', errorCode: null })
    })
    expect(existsSync(join(dir, 'tiles', 'BM-9011.mbtiles'))).toBe(true)
    expect(existsSync(join(dir, 'uploads', 'BM-9011.pdf'))).toBe(false)
    expect(events.map((e) => JSON.parse(e).data).filter((d) => d.id === 'BM-9011')).toEqual([
      { kind: 'basemap_status', id: 'BM-9011' },
      { kind: 'basemap_status', id: 'BM-9011' },
    ])
  })

  it('stale uploading row is failed and its parts removed', async () => {
    const { dir, ctx } = await jobCtx()
    const stale = join(dir, 'uploads', 'BM-9012')
    const fresh = join(dir, 'uploads', 'BM-9013')
    for (const d of [stale, fresh]) {
      await mkdir(d)
      await writeFile(join(d, 'part-1'), 'x')
    }
    await withRollback(async (sql) => {
      await insert(sql, 'BM-9012', 'uploading', new Date(Date.now() - 25 * 3600_000))
      await insert(sql, 'BM-9013', 'uploading')
      await sweepQueue(sql, ctx)
      expect(await statusOf(sql, 'BM-9012')).toEqual({ status: 'failed', errorCode: 'UPLOAD_ABANDONED' })
      expect(await statusOf(sql, 'BM-9013')).toEqual({ status: 'uploading', errorCode: null })
    })
    expect(existsSync(stale)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
  })

  it('row deleted during conversion: tiles removed, not marked ready', async () => {
    const { dir, ctx } = await jobCtx()
    await writeFile(join(dir, 'uploads', 'BM-9014.pdf'), '%PDF-1.7')
    await withRollback(async (sql) => {
      await insert(sql, 'BM-9014', 'queued')
      fake.during = async () => {
        await sql`DELETE FROM site_basemap WHERE id = 'BM-9014'`
      }
      try {
        expect(await processJob(sql, 'BM-9014', ctx)).toBe(true)
      } finally {
        fake.during = null
      }
      expect(await statusOf(sql, 'BM-9014')).toBeUndefined()
    })
    expect(existsSync(join(dir, 'tiles', 'BM-9014.mbtiles'))).toBe(false)
  })
})

// Redis lokal project ini; stream uji sekali pakai (bukan nama produksi), dihapus setelah tes
describe.skipIf(!process.env.REDIS_URL)('mapconv stream', () => {
  const names = {
    stream: `test:mapconv:${process.pid}:${Date.now()}`,
    group: 'test-mapconv',
    consumer: 'test',
  }
  let redis: Redis
  const add = (id: string) =>
    redis.xadd(names.stream, '*', STREAM_DATA_FIELD, JSON.stringify({ basemapId: id }))

  beforeAll(() => {
    redis = createRedis('mapconv-test', { db: 15 })
  })
  afterAll(async () => {
    await redis.del(names.stream)
    await redis.quit()
  })

  it('ensureGroup delivers jobs queued before the group existed', async () => {
    await add('BM-9101')
    await ensureGroup(redis, names)
    await ensureGroup(redis, names)
    const seen: string[] = []
    const handle = async (job: { basemapId: string } | null) => {
      seen.push(job?.basemapId ?? 'rusak')
    }
    const cursor = await consumeStep(redis, '0', handle, names, 100)
    expect(cursor).toBe('>')
    await consumeStep(redis, cursor, handle, names, 100)
    expect(seen).toEqual(['BM-9101'])
  })

  it('a job whose handler throws stays pending and is retried from cursor 0', async () => {
    await ensureGroup(redis, names)
    await add('BM-9102')
    const fail = async () => {
      throw new Error('db down')
    }
    await expect(consumeStep(redis, '>', fail, names, 100)).rejects.toThrow('db down')
    const seen: string[] = []
    await consumeStep(redis, '0', async (job) => void seen.push(job?.basemapId ?? 'rusak'), names, 100)
    expect(seen).toEqual(['BM-9102'])
    const [pending] = (await redis.xpending(names.stream, names.group)) as [number]
    expect(pending).toBe(0)
  })
})

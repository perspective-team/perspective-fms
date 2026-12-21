// Peta dasar: upload bertahap, antre konversi, aktifkan, hapus, cek file hilang.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { STREAMS } from '@fms/shared'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const redisMock = vi.hoisted(() => ({ xadd: vi.fn(async () => '1-0') }))
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))
vi.mock('@/server/ops', () => ({ publishUi: vi.fn(async () => {}) }))
const tx = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/server/db', async () => {
  const { asRootDb } = await import('@fms/db/test-db')
  return {
    db: () => {
      if (!tx.current) throw new Error('transaksi tes belum dibuka')
      return asRootDb(tx.current as Db)
    },
  }
})

const ops = await import('@/server/ops')
const svc = await import('./basemap.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const PDF_HEAD = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x0a])
const PART = 8 * 1024 * 1024
const ACTOR = 'admin'
const PROCESSED_AT = new Date('2026-12-01T00:00:00Z')

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'site-maps-web-'))
  process.env.SITE_MAPS_DIR = dir
  // .env laptop bisa berisi FMS_SITE (make site): file tes ada di akar folder, bukan subfolder site
  process.env.FMS_SITE = ''
})
afterEach(() => {
  vi.clearAllMocks()
})

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    tx.current = sql
    try {
      await sql`DELETE FROM site_basemap`
      return await fn(sql)
    } finally {
      tx.current = null
    }
  })
}

async function fail(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e as { status: number; code: string; message: string; extra?: Record<string, unknown> }
  }
  throw new Error('harusnya gagal')
}

/** Isi potongan: potongan 1 diawali `%PDF-`, sisanya nol. */
function part(size: number, first = false): Uint8Array {
  const b = new Uint8Array(size)
  if (first) b.set(PDF_HEAD)
  return b
}

async function insert(sql: Db, id: string, status: string, active = false) {
  await sql`INSERT INTO site_basemap (id, name, source_name, source_kind, source_bytes, parts_total, status,
                                      bounds, min_zoom, max_zoom, is_active, created_by, processed_at)
            VALUES (${id}, 'tes', 'tes.pdf', 'pdf', 100, 1, ${status},
                    ST_MakeEnvelope(116.83, -0.63, 116.86, -0.60, 4326), 14, 18, ${active}, ${ACTOR},
                    ${PROCESSED_AT})`
}

async function tilesFor(id: string) {
  await mkdir(join(dir, 'tiles'), { recursive: true })
  await writeFile(join(dir, 'tiles', `${id}.mbtiles`), 'x')
}

describe.skipIf(skip)('peta dasar', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('create rejects files over 1 GB', async () => {
    await open(async () => {
      const e = await fail(svc.createUpload({ name: 'Ortho', fileName: 'a.pdf', bytes: 2 ** 30 + 1 }, ACTOR))
      expect(e).toMatchObject({ status: 413, code: 'FILE_TOO_BIG' })
    })
  })

  it('first part must be pdf or tiff', async () => {
    await open(async () => {
      const s = await svc.createUpload({ name: 'Ortho', fileName: 'a.pdf', bytes: 100 }, ACTOR)
      expect(s).toMatchObject({ partSize: PART, partsTotal: 1 })
      const e = await fail(svc.putPart(s.id, 1, new TextEncoder().encode('PK\u0003\u0004 zip bukan peta')))
      expect(e).toMatchObject({ status: 415, code: 'FILE_TYPE' })
      const short = await fail(svc.putPart(s.id, 1, new Uint8Array([0x25, 0x50, 0x44])))
      expect(short).toMatchObject({ status: 415, code: 'FILE_TYPE' })
    })
  })

  it('re-sending a part replaces it', async () => {
    await open(async () => {
      const s = await svc.createUpload({ name: 'Ortho', fileName: 'a.pdf', bytes: PART + 10 }, ACTOR)
      expect(s.partsTotal).toBe(2)
      await svc.putPart(s.id, 2, part(99))
      expect(await svc.putPart(s.id, 2, part(10))).toEqual({ received: [2] })
      expect(await svc.putPart(s.id, 1, part(PART, true))).toEqual({ received: [1, 2] })
      expect((await svc.completeUpload(s.id, ACTOR)).status).toBe('queued')
    })
  })

  it('complete fails when a part is missing', async () => {
    await open(async () => {
      const s = await svc.createUpload({ name: 'Ortho', fileName: 'a.pdf', bytes: PART + 10 }, ACTOR)
      await svc.putPart(s.id, 1, part(PART, true))
      const e = await fail(svc.completeUpload(s.id, ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'PARTS_MISSING', extra: { missing: [2] } })
      expect(redisMock.xadd).not.toHaveBeenCalled()
    })
  })

  it('complete queues job and writes audit_log', async () => {
    await open(async (sql) => {
      const s = await svc.createUpload({ name: 'Ortho', fileName: 'a.pdf', bytes: 100 }, ACTOR)
      await svc.putPart(s.id, 1, part(100, true))
      await svc.completeUpload(s.id, ACTOR)
      const [row] = await sql<{ status: string }[]>`SELECT status FROM site_basemap WHERE id = ${s.id}`
      expect(row?.status).toBe('queued')
      expect(existsSync(join(dir, 'uploads', `${s.id}.pdf`))).toBe(true)
      expect(existsSync(join(dir, 'uploads', s.id))).toBe(false)
      expect(redisMock.xadd).toHaveBeenCalledWith(
        STREAMS.mapconvJobs,
        'MAXLEN',
        '~',
        expect.anything(),
        '*',
        expect.anything(),
        JSON.stringify({ basemapId: s.id }),
      )
      const audit = await sql`SELECT 1 FROM audit_log WHERE action = 'basemap.upload' AND entity_id = ${s.id}
                                AND entity = 'site_basemap'`
      expect(audit.length).toBe(1)
      expect(ops.publishUi).toHaveBeenCalledWith({
        type: 'site_changed',
        data: { kind: 'basemap_status', id: s.id },
      })
    })
  })

  it('delete while processing is refused', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'processing')
      expect(await fail(svc.remove('BM-9001', ACTOR))).toMatchObject({
        status: 409,
        code: 'BASEMAP_PROCESSING',
      })
      expect((await sql`SELECT 1 FROM site_basemap WHERE id = 'BM-9001'`).length).toBe(1)
    })
  })

  it('activate requires ready', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'queued')
      const e = await fail(svc.activate('BM-9001', ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'BASEMAP_NOT_READY' })
    })
  })

  it('only one active basemap', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'ready')
      await insert(sql, 'BM-9002', 'ready')
      await svc.activate('BM-9001', ACTOR)
      await svc.activate('BM-9002', ACTOR)
      const rows = await sql<{ id: string }[]>`SELECT id FROM site_basemap WHERE is_active`
      expect(rows.map((r) => r.id)).toEqual(['BM-9002'])
      await svc.deactivate('BM-9002', ACTOR)
      expect((await sql`SELECT 1 FROM site_basemap WHERE is_active`).length).toBe(0)
      const audit = await sql<{ action: string }[]>`
        SELECT action FROM audit_log WHERE entity = 'site_basemap' AND entity_id IN ('BM-9001', 'BM-9002')`
      expect(audit.map((a) => a.action).sort()).toEqual([
        'basemap.activate',
        'basemap.activate',
        'basemap.deactivate',
      ])
    })
  })

  it('delete active basemap is refused', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'ready', true)
      await insert(sql, 'BM-9002', 'ready')
      await tilesFor('BM-9002')
      expect(await fail(svc.remove('BM-9001', ACTOR))).toMatchObject({ status: 409, code: 'BASEMAP_ACTIVE' })
      await svc.remove('BM-9002', ACTOR)
      expect((await sql`SELECT 1 FROM site_basemap WHERE id = 'BM-9002'`).length).toBe(0)
      expect(existsSync(join(dir, 'tiles', 'BM-9002.mbtiles'))).toBe(false)
      const audit =
        await sql`SELECT 1 FROM audit_log WHERE action = 'basemap.delete' AND entity_id = 'BM-9002'`
      expect(audit.length).toBe(1)
    })
  })

  it('list marks missing file', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'ready', true)
      await insert(sql, 'BM-9002', 'ready')
      await tilesFor('BM-9002')
      const rows = await svc.list()
      const gone = rows.find((r) => r.id === 'BM-9001')
      expect(gone).toMatchObject({ status: 'failed', errorCode: 'MISSING_FILE', isActive: false })
      expect(gone?.errorMessage).toContain('Upload ulang')
      expect(rows.find((r) => r.id === 'BM-9002')).toMatchObject({
        status: 'ready',
        isActive: false,
        bounds: [116.83, -0.63, 116.86, -0.6],
        outsideSite: false,
      })
      expect(await svc.siteMap()).toEqual({ basemap: null, overlays: [] })
    })
  })

  it('site map returns the active basemap', async () => {
    await open(async (sql) => {
      await insert(sql, 'BM-9001', 'ready', true)
      await tilesFor('BM-9001')
      expect(await svc.siteMap()).toEqual({
        basemap: {
          id: 'BM-9001',
          version: PROCESSED_AT.getTime(),
          bounds: [116.83, -0.63, 116.86, -0.6],
          minZoom: 14,
          maxZoom: 18,
        },
        overlays: [],
      })
    })
  })
})

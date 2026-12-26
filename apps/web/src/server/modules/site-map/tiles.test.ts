// Tile peta dasar dari MBTiles (skema TMS) dan cek cookie tanpa DB.
import { mkdir, mkdtemp, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sealData } from 'iron-session'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { TEST_SITE } from '@/server/test-site'

vi.mock('server-only', () => ({}))
const SECRET = 'tes-secret-yang-panjangnya-lebih-dari-32-karakter'
vi.mock('@/server/env', () => ({ env: () => ({ SESSION_SECRET: SECRET, COOKIE_SECURE: false }) }))

/** Site yang boleh dibuka per akun. */
const GRANTS: Record<string, string[]> = { admin: [TEST_SITE.id], lain: ['mbma'], kosong: [] }
const accountSites = vi.fn(async ({ userId: id = '' }: { userId?: string }) => ({
  account: GRANTS[id] ? { id } : null,
  sites: (GRANTS[id] ?? []).map((s) => ({ id: s })),
}))
vi.mock('@/server/sites', async (orig) => ({ ...(await orig<object>()), accountSites }))

const { readTile, closeTiles } = await import('./tiles')
const { tileController } = await import('./basemap.controller')
const { TTL_S } = await import('@/server/auth/session')
const { SiteNotFoundError } = await import('@/server/site-context')

const TILE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3])
let dir = ''

/** MBTiles berisi satu tile XYZ z=2 x=1 y=0 (TMS baris 3). */
function mbtiles(path: string, tile: Uint8Array) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE tiles (zoom_level int, tile_column int, tile_row int, tile_data blob)')
  db.prepare('INSERT INTO tiles VALUES (2, 1, 3, ?)').run(tile)
  db.close()
}

beforeAll(async () => {
  const base = await mkdtemp(join(tmpdir(), 'site-maps-tiles-'))
  process.env.SITE_MAPS_DIR = base
  dir = join(base, TEST_SITE.id)
  await mkdir(join(dir, 'tiles'), { recursive: true })
  mbtiles(join(dir, 'tiles', 'BM-9001.mbtiles'), TILE)
})

/** Ditolak sama persis dengan site yang tidak ada. */
const denied = (cookie: string | null) => expect(call(cookie)).rejects.toBeInstanceOf(SiteNotFoundError)

const call = (cookie: string | null, id = 'BM-9001', y = '0') =>
  tileController(
    new Request('http://x/api/map/tiles?v=1733000000000', { headers: cookie ? { cookie } : {} }),
    {
      id,
      z: '2',
      x: '1',
      y,
    },
  )

describe('tile', () => {
  it('readTile membalik baris TMS, tile tidak ada = null', () => {
    expect(readTile('BM-9001', 2, 1, 0)).toEqual(TILE)
    expect(readTile('BM-9001', 2, 1, 3)).toBeNull()
    expect(readTile('BM-9999', 2, 1, 0)).toBeNull()
    closeTiles('BM-9001')
  })

  it('readTile reopens a replaced file (id reused after reset)', async () => {
    const other = new Uint8Array([0x52, 0x49, 0x46, 0x46, 9, 9, 9])
    mbtiles(join(dir, 'tiles', 'BM-9002.mbtiles'), TILE)
    expect(readTile('BM-9002', 2, 1, 0)).toEqual(TILE)
    const tmp = join(dir, 'BM-9002.new')
    mbtiles(tmp, other)
    await rename(tmp, join(dir, 'tiles', 'BM-9002.mbtiles'))
    expect(readTile('BM-9002', 2, 1, 0)).toEqual(other)
    closeTiles('BM-9002')
  })

  it('tile route accepts tablet cookie', async () => {
    const sealed = await sealData(
      { siteId: TEST_SITE.id, unitId: 'DT-101', operatorId: 'OP-001', sessionId: 1 },
      { password: SECRET },
    )
    const res = await call(`fms_lang=id; fms_tablet=${sealed}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(TILE)
    expect((await call(`fms_tablet=${sealed}`, 'BM-9001', '3')).status).toBe(204)
    expect((await call(`fms_tablet=${sealed}`, 'BM-9999')).status).toBe(404)
  })

  it('tile route accepts control room cookie', async () => {
    const sealed = await sealData(
      { userId: 'admin', pw: 'x', role: 'admin', name: 'A' },
      { password: SECRET },
    )
    expect((await call(`fms_session=${sealed}`)).status).toBe(200)
  })

  const seal = (data: object) => sealData(data, { password: SECRET })

  it('sesi untuk site lain, tanpa site, atau akun tanpa akses: ditolak', async () => {
    const tablet = { unitId: 'DT-101', operatorId: 'OP-001', sessionId: 1 }
    await denied(`fms_tablet=${await seal({ ...tablet, siteId: 'mbma' })}`)
    await denied(`fms_tablet=${await seal(tablet)}`)
    for (const userId of ['lain', 'kosong', 'nonaktif'])
      await denied(`fms_session=${await seal({ userId, pw: 'x' })}`)
  })

  it('cookie control room lewat masa berlakunya: ditolak', async () => {
    const sealed = await sealData({ userId: 'admin', pw: 'x' }, { password: SECRET, ttl: TTL_S })
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      expect((await call(`fms_session=${sealed}`)).status).toBe(200)
      // iron memberi kelonggaran jam 60 detik
      vi.setSystemTime(Date.now() + (TTL_S + 61) * 1000)
      await denied(`fms_session=${sealed}`)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cookie dari sebelum ada tanda password: ditolak', async () => {
    await denied(`fms_session=${await seal({ userId: 'admin' })}`)
  })

  it('cookie control room tanpa akses tidak menutupi cookie tablet yang sah', async () => {
    const tablet = await seal({ siteId: TEST_SITE.id, sessionId: 1 })
    const both = `fms_session=${await seal({ userId: 'lain', pw: 'x' })}; fms_tablet=${tablet}`
    expect((await call(both)).status).toBe(200)
  })

  it('akses control room dibaca ulang tiap 30 detik, kegagalan tidak disimpan', async () => {
    GRANTS.cabut = [TEST_SITE.id]
    const cookie = `fms_session=${await seal({ userId: 'cabut', pw: 'x' })}`
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      accountSites.mockClear()
      accountSites.mockRejectedValueOnce(new Error('db mati'))
      await expect(call(cookie)).rejects.toThrow('db mati')
      expect((await call(cookie)).status).toBe(200)
      GRANTS.cabut = []
      expect((await call(cookie)).status).toBe(200)
      expect(accountSites).toHaveBeenCalledTimes(2)
      vi.setSystemTime(Date.now() + 30_000)
      await denied(cookie)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cache akses per password: sesi lama tidak menumpang sesi yang masih sah', async () => {
    accountSites.mockClear()
    for (const pw of ['lama', 'baru', 'baru'])
      await call(`fms_session=${await seal({ userId: 'admin', pw })}`)
    expect(accountSites.mock.calls.map(([c]) => (c as { pw?: string }).pw)).toEqual(['lama', 'baru'])
  })

  it('tile route rejects anonymous', async () => {
    await denied(null)
    await denied('fms_tablet=palsu')
    await denied('fms_session=%E0')
    const other = await sealData(
      { userId: 'admin', pw: 'x' },
      { password: 'kunci-lain-yang-juga-lebih-dari-32-karakter' },
    )
    await denied(`fms_session=${other}`)
  })
})

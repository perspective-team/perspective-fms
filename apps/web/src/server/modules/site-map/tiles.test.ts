// Tile peta dasar dari MBTiles (skema TMS) dan cek cookie tanpa DB.
import { mkdir, mkdtemp, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sealData } from 'iron-session'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const SECRET = 'tes-secret-yang-panjangnya-lebih-dari-32-karakter'
vi.mock('@/server/env', () => ({ env: () => ({ SESSION_SECRET: SECRET, COOKIE_SECURE: false }) }))

const { readTile, closeTiles } = await import('./tiles')
const { tileController } = await import('./basemap.controller')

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
  dir = await mkdtemp(join(tmpdir(), 'site-maps-tiles-'))
  process.env.SITE_MAPS_DIR = dir
  // .env laptop bisa berisi FMS_SITE (make site): file tes ada di akar folder, bukan subfolder site
  process.env.FMS_SITE = ''
  await mkdir(join(dir, 'tiles'))
  mbtiles(join(dir, 'tiles', 'BM-9001.mbtiles'), TILE)
})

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
      { unitId: 'DT-101', operatorId: 'OP-001', sessionId: 1 },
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
    const sealed = await sealData({ userId: 'admin', role: 'admin', name: 'A' }, { password: SECRET })
    expect((await call(`fms_session=${sealed}`)).status).toBe(200)
  })

  it('tile route rejects anonymous', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('fms_tablet=palsu')).status).toBe(401)
    expect((await call('fms_session=%E0')).status).toBe(401)
    const other = await sealData(
      { userId: 'admin' },
      { password: 'kunci-lain-yang-juga-lebih-dari-32-karakter' },
    )
    expect((await call(`fms_session=${other}`)).status).toBe(401)
  })
})

// Overlay desain pit dari DXF: pratinjau (transform PostGIS), simpan + validasi ulang, tampil/sembunyi.
import { readFileSync } from 'node:fs'
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { dist, LocalProjection, SITE_ORIGIN } from '@fms/domain'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/redis', () => ({ redis: () => ({}) }))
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
const overlay = await import('./overlay.service')
const basemap = await import('./basemap.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const ACTOR = 'admin'
const sample = readFileSync(
  new URL('../../../../../../e2e/fixtures/maps/design-sample.dxf', import.meta.url),
  'utf8',
)

afterEach(() => {
  vi.clearAllMocks()
})

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    tx.current = sql
    try {
      await sql`DELETE FROM site_overlay`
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
    return e as { status: number; code: string; message: string }
  }
  throw new Error('harusnya gagal')
}

const dxfWithPoint = (x: number, y: number) =>
  `0\nSECTION\n2\nENTITIES\n0\nPOINT\n8\nP\n10\n${x}\n20\n${y}\n30\n10\n0\nENDSEC\n0\nEOF\n`

type Coord = [number, number]
const fc = (features: unknown[]) => ({ type: 'FeatureCollection' as const, features }) as never
const line = (coords: Coord[], elev: number | null = null) => ({
  type: 'Feature',
  properties: { elev },
  geometry: { type: 'LineString', coordinates: coords },
})
const SITE: Coord = [116.8487, -0.6186]
const input = (data: unknown) => ({
  name: 'Desain',
  epsg: 32750,
  fileName: 'desain.dxf',
  data: data as never,
})

describe.skipIf(skip)('overlay desain pit', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('preview transforms with epsg', async () => {
    await open(async () => {
      const p = await overlay.preview(sample, 'design-sample.dxf', 32750)
      expect(p).toMatchObject({
        name: 'design-sample',
        epsg: 32750,
        lineCount: 6,
        pointCount: 5,
        elevMin: 260,
        elevMax: 305.2,
        outsideSite: false,
      })
      expect(p.layers).toContain('BENCH_300')
      expect(p.data.features).toHaveLength(11)
      // vertex pertama bench 300 dibuat skrip di x=20 m, y=0 m dari SITE_ORIGIN
      const first = p.data.features[0]?.geometry
      if (first?.type !== 'LineString') throw new Error('fitur pertama harusnya garis')
      const proj = new LocalProjection(SITE_ORIGIN)
      const [lon, lat] = first.coordinates[0] as Coord
      expect(dist(proj.toXY(lon, lat), { x: 20, y: 0 })).toBeLessThan(1)
      expect(p.bounds[0]).toBeLessThan(p.bounds[2])
      expect(p.data.features[0]?.properties).toEqual({ elev: 300 })
    })
  })

  it('wrong zone suggests the zone that lands inside the site', async () => {
    await open(async () => {
      // 52S: desain bergeser 12 derajat ke timur (Maluku), masih Indonesia tapi di luar site
      const p = await overlay.preview(sample, 'design-sample.dxf', 32752)
      expect(p).toMatchObject({ outsideSite: true, suggestedEpsg: 32750 })
      const ok = await overlay.preview(sample, 'design-sample.dxf', 32750)
      expect(ok.suggestedEpsg).toBeNull()
    })
    await open(async () => {
      // 50N: northing 9,9 juta dibaca utara = dekat kutub, keluar Indonesia; saran ikut di body error
      const e = await fail(overlay.preview(sample, 'design-sample.dxf', 32650))
      expect(e).toMatchObject({ code: 'OUT_OF_REGION', extra: { suggestedEpsg: 32750 } })
    })
    await open(async () => {
      const e = await fail(overlay.preview(dxfWithPoint(1e15, 1e15), 'ngawur.dxf', 32750))
      expect(e).toMatchObject({ code: 'OUT_OF_REGION', extra: { suggestedEpsg: null } })
    })
  })

  it('preview rejects out of region', async () => {
    await open(async () => {
      const e = await fail(overlay.preview(dxfWithPoint(900000, 500000), 'jauh.dxf', 32750))
      expect(e).toMatchObject({ status: 400, code: 'OUT_OF_REGION' })
    })
  })

  it('preview rejects numbers PostGIS cannot project or that land outside Indonesia', async () => {
    // 1e15: PROJ melempar "Point outside of projection domain"; 1e9: hasilnya lat -58 (angka biasa)
    await open(async () => {
      const e = await fail(overlay.preview(dxfWithPoint(1e15, 1e15), 'ngawur.dxf', 32750))
      expect(e).toMatchObject({ status: 400, code: 'OUT_OF_REGION' })
    })
    await open(async () => {
      const e = await fail(overlay.preview(dxfWithPoint(1e9, 5e5), 'grid-lokal.dxf', 32750))
      expect(e).toMatchObject({ status: 400, code: 'OUT_OF_REGION' })
    })
  })

  it('save validates vertex limit', async () => {
    await open(async (sql) => {
      const big = Array.from({ length: 100_001 }, (_, i) => [116.8 + i * 1e-7, -0.6] as Coord)
      expect(await fail(overlay.create(input(fc([line(big)])), ACTOR))).toMatchObject({
        status: 400,
        code: 'DXF_TOO_MANY',
      })
      const far: Coord[] = [SITE, [10, 10]]
      expect(await fail(overlay.create(input(fc([line(far)])), ACTOR))).toMatchObject({
        status: 400,
        code: 'OUT_OF_REGION',
      })
      expect(await fail(overlay.create(input(fc([])), ACTOR))).toMatchObject({ code: 'DXF_EMPTY' })
      const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM site_overlay`
      expect(n?.n).toBe(0)
    })
  })

  it('save stores derived fields, audit, and announces', async () => {
    await open(async (sql) => {
      const p = await overlay.preview(sample, 'design-sample.dxf', 32750)
      const row = await overlay.create(input(p.data), ACTOR)
      expect(row).toMatchObject({
        name: 'Desain',
        epsg: 32750,
        lineCount: 6,
        pointCount: 5,
        elevMin: 260,
        elevMax: 305.2,
        isVisible: true,
      })
      expect(row.id).toMatch(/^OV-\d{4,}$/)
      expect(await overlay.list()).toHaveLength(1)
      const [a] = await sql<{ action: string }[]>`SELECT action FROM audit_log WHERE entity_id = ${row.id}`
      expect(a?.action).toBe('overlay.create')
      expect(ops.publishUi).toHaveBeenCalledWith({
        type: 'site_changed',
        data: { kind: 'overlay', id: row.id },
      })
    })
  })

  it('hidden overlay not in site map', async () => {
    await open(async (sql) => {
      const p = await overlay.preview(sample, 'design-sample.dxf', 32750)
      const row = await overlay.create(input(p.data), ACTOR)
      const shown = await basemap.siteMap()
      expect(shown.overlays).toHaveLength(1)
      expect(shown.overlays[0]).toMatchObject({ id: row.id, name: 'Desain' })
      expect(shown.overlays[0]?.data.features).toHaveLength(11)

      await overlay.setVisible(row.id, false, ACTOR)
      expect((await basemap.siteMap()).overlays).toEqual([])
      expect((await overlay.list())[0]?.isVisible).toBe(false)

      await overlay.setVisible(row.id, true, ACTOR)
      expect((await basemap.siteMap()).overlays).toHaveLength(1)

      await overlay.remove(row.id, ACTOR)
      expect(await overlay.list()).toEqual([])
      const acts = await sql<{ action: string }[]>`
        SELECT action FROM audit_log WHERE entity_id = ${row.id} ORDER BY id`
      expect(acts.map((a) => a.action)).toEqual([
        'overlay.create',
        'overlay.hide',
        'overlay.show',
        'overlay.delete',
      ])
      expect(await fail(overlay.remove(row.id, ACTOR))).toMatchObject({ status: 404, code: 'NOT_FOUND' })
    })
  })
})

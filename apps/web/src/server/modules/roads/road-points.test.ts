// STA manual (road_point kind 'sta'): tempel ke ruas terdekat <= 30 m, label default dari chainage jalan.
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { dist } from '@fms/domain'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const redisMock = { status: 'ready', hget: vi.fn(async () => '2026-11-05T02:00:00.000Z') }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  publishUi: vi.fn(async () => {}),
  sendSim: vi.fn(async () => {}),
}))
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
const points = await import('./road-points.service')
const roads = await import('./roads.service')
const { buildRoadGraph, resetRoadGraph } = await import('../routes/road-graph')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

afterEach(() => {
  resetRoadGraph()
  vi.clearAllMocks()
})

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withFleetRollback(async (sql) => {
    tx.current = sql
    try {
      return await fn(sql)
    } finally {
      tx.current = null
      resetRoadGraph()
    }
  })
}

async function fail(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e as { status: number; code: string }
  }
  throw new Error('harusnya gagal')
}

/** Titik di ruas pada fraksi panjang `f`, digeser `sideM` tegak lurus. */
async function along(sql: Db, id: string, f: number, sideM: number): Promise<[number, number]> {
  const g = await buildRoadGraph(sql)
  const e = g.edges.get(id)
  if (!e) throw new Error(id)
  let acc = 0
  for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1]
    const b = e.pts[i]
    if (!a || !b) continue
    const l = dist(a, b)
    if (acc + l >= e.lengthM * f) {
      const t = (e.lengthM * f - acc) / l
      const x = a.x + (b.x - a.x) * t - ((b.y - a.y) / l) * sideM
      const y = a.y + (b.y - a.y) * t + ((b.x - a.x) / l) * sideM
      return g.proj.toLonLat(x, y)
    }
    acc += l
  }
  throw new Error('no point')
}

async function geomOf(sql: Db, id: string) {
  const [r] = await sql<{ seg: string; c: [number, number]; off: number }[]>`
    SELECT segment_id AS seg, (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS c, offset_m::float8 AS off
    FROM road_point WHERE id = ${id}`
  return r
}

describe.skipIf(skip)('STA manual', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('8 m di samping E02: tempel ke E02, label default dari chainage, titik di jalan', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E02', 0.3, 8)
      const r = await points.createSta({ lon, lat }, 'dispatcher')
      expect(r.id).toBe('STA-0001')
      expect(r.segmentId).toBe('E02')
      expect(r.label).toMatch(/^STA \d+\+\d{3}$/)
      const [d] = await sql<{ m: number }[]>`
        SELECT ST_Distance(p.geom::geography, s.geom::geography) AS m
        FROM road_point p JOIN road_segment s ON s.id = p.segment_id WHERE p.id = ${r.id}`
      expect(d?.m).toBeLessThan(0.5)
      expect(ops.publishUi).toHaveBeenCalledWith({ type: 'site_changed', data: { kind: 'road' } })
      const geo = await roads.roadsGeo()
      const f = geo.sta.features.find((x) => x.properties.id === r.id)
      expect(f?.properties).toMatchObject({ source: 'manual', label: r.label, road: 'HR-01' })
    })
  })

  it('lebih dari 30 m dari jalan: 400 STA_NO_ROAD; label sendiri dipakai', async () => {
    await open(async () => {
      expect(await fail(points.createSta({ lon: 116.8564, lat: -0.6358 }, 'dispatcher'))).toMatchObject({
        status: 400,
        code: 'STA_NO_ROAD',
      })
    })
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E02', 0.5, 5)
      const r = await points.createSta({ lon, lat, label: 'STA Pos Jaga' }, 'dispatcher')
      expect(r.label).toBe('STA Pos Jaga')
      await points.updateSta(r.id, { label: 'STA Pos Baru' }, 'dispatcher')
      expect((await points.listSta()).find((x) => x.id === r.id)?.label).toBe('STA Pos Baru')
      await points.removeSta(r.id, 'dispatcher')
      expect((await points.listSta()).some((x) => x.id === r.id)).toBe(false)
    })
  })

  it('ruas induk dipecah: STA pindah ke potongan baru, posisi sama', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E02', 0.8, 3)
      const r = await points.createSta({ lon, lat }, 'dispatcher')
      const before = await geomOf(sql, r.id)
      await roads.createRoad(
        {
          roadCode: 'JC-01',
          roadName: 'Jalan Uji',
          kind: 'access',
          speedLimitKmh: 20,
          widthM: 15,
          twoWay: true,
          coordinates: [await along(sql, 'E02', 0.5, 150), await along(sql, 'E02', 0.5, 2)],
        },
        'dispatcher',
      )
      const after = await geomOf(sql, r.id)
      expect(after?.seg).not.toBe('E02')
      expect(after?.seg).toMatch(/^E-\d{3}$/)
      expect(after?.c).toEqual(before?.c)
      expect(after?.off ?? 0).toBeLessThan(before?.off ?? 0)
    })
  })
})

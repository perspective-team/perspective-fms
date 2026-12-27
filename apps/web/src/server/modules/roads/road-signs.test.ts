// Rambu (road_point kind 'sign'): tempel ke ruas terdekat <= 30 m, aturan batas speed/teks, ikut pindah saat ruas dipecah.
import type { Db } from '@fms/db'
import { loadSpeedSigns } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { dist, headingDeg, signLimit } from '@fms/domain'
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
const signs = await import('./road-signs.service')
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
      await sql`DELETE FROM road_point WHERE kind = 'sign'`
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

describe.skipIf(skip)('rambu jalan', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('tikungan 8 m di samping E03: RS-0001 menempel ke jalan, dua arah, diumumkan', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E03', 0.5, 8)
      const r = await signs.createSign({ lon, lat, signType: 'sharp_curve' }, 'dispatcher')
      expect(r.id).toBe('RS-0001')
      expect(r.segmentId).toBe('E03')
      const [d] = await sql<{ m: number; direction: string }[]>`
        SELECT ST_Distance(p.geom::geography, s.geom::geography) AS m, p.direction
        FROM road_point p JOIN road_segment s ON s.id = p.segment_id WHERE p.id = ${r.id}`
      expect(d?.m).toBeLessThan(0.5)
      expect(d?.direction).toBe('both')
      expect(ops.publishOps).toHaveBeenCalledWith(expect.objectContaining({ type: 'road_changed' }))
    })
  })

  it('klik dua kali di titik yang sama: rambu yang sudah ada dipakai, jenis lain tetap dibuat (#35)', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E03', 0.5, 8)
      const a = await signs.createSign({ lon, lat, signType: 'sharp_curve' }, 'dispatcher')
      const b = await signs.createSign({ lon, lat, signType: 'sharp_curve' }, 'dispatcher')
      const c = await signs.createSign({ lon, lat, signType: 'stop' }, 'dispatcher')
      expect(b.id).toBe(a.id)
      expect(c.id).not.toBe(a.id)
      expect(ops.publishOps).toHaveBeenCalledTimes(2)
    })
  })

  it('aturan: batas tanpa angka, teks tanpa isi, jauh dari jalan', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E03', 0.5, 4)
      expect(await fail(signs.createSign({ lon, lat, signType: 'speed_limit' }, 'dispatcher'))).toMatchObject(
        {
          status: 400,
          code: 'SIGN_LIMIT_REQUIRED',
        },
      )
      expect(await fail(signs.createSign({ lon, lat, signType: 'text' }, 'dispatcher'))).toMatchObject({
        status: 400,
        code: 'SIGN_TEXT_REQUIRED',
      })
      const [flon, flat] = await along(sql, 'E03', 0.5, 60)
      expect(
        await fail(signs.createSign({ lon: flon, lat: flat, signType: 'stop' }, 'dispatcher')),
      ).toMatchObject({ status: 400, code: 'SIGN_NO_ROAD' })
    })
  })

  it('roadsGeo: rambu ikut, has_speed_sign, arah rambu', async () => {
    await open(async (sql) => {
      const g = await buildRoadGraph(sql)
      const [lon, lat] = await along(sql, 'E02', 0.5, 3)
      const fwd = await signs.createSign(
        { lon, lat, signType: 'speed_limit', speedLimitKmh: 25, direction: 'forward' },
        'dispatcher',
      )
      const rev = await signs.createSign({ lon, lat, signType: 'dust', direction: 'reverse' }, 'dispatcher')
      const both = await signs.createSign({ lon, lat, signType: 'stop' }, 'dispatcher')
      const geo = await roads.roadsGeo()
      const byId = (id: string) => geo.signs.features.find((f) => f.properties.id === id)?.properties
      expect(byId(fwd.id)).toMatchObject({ sign_type: 'speed_limit', speed_limit_kmh: 25, road: 'HR-01' })
      const seg = (id: string) => geo.segments.features.find((f) => f.properties.id === id)?.properties
      expect(seg('E02')?.has_speed_sign).toBe(true)
      expect(seg('E03')?.has_speed_sign).toBe(false)
      const a = await along(sql, 'E02', 0.49, 0)
      const b = await along(sql, 'E02', 0.51, 0)
      const road = headingDeg(g.proj.toXY(a[0], a[1]), g.proj.toXY(b[0], b[1]))
      const diff = (x: number, y: number) => Math.min(Math.abs(x - y) % 360, 360 - (Math.abs(x - y) % 360))
      expect(diff(byId(fwd.id)?.bearing ?? -999, road)).toBeLessThan(5)
      expect(diff(byId(rev.id)?.bearing ?? -999, (road + 180) % 360)).toBeLessThan(5)
      expect(byId(both.id)?.bearing).toBeNull()
    })
  })

  it('ubah dan hapus: aturan tetap, nonaktif hilang dari peta, ID tidak dikenal 404', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E03', 0.3, 4)
      const r = await signs.createSign({ lon, lat, signType: 'stop' }, 'dispatcher')
      expect(await fail(signs.updateSign(r.id, { signType: 'speed_limit' }, 'dispatcher'))).toMatchObject({
        status: 400,
        code: 'SIGN_LIMIT_REQUIRED',
      })
      await signs.updateSign(r.id, { signType: 'speed_limit', speedLimitKmh: 30 }, 'dispatcher')
      expect(
        (await roads.roadsGeo()).signs.features.find((f) => f.properties.id === r.id)?.properties,
      ).toMatchObject({
        sign_type: 'speed_limit',
        speed_limit_kmh: 30,
      })
      await signs.updateSign(r.id, { isActive: false }, 'dispatcher')
      expect((await roads.roadsGeo()).signs.features.some((f) => f.properties.id === r.id)).toBe(false)
      await signs.removeSign(r.id, 'dispatcher')
      const rows = await sql`SELECT 1 FROM road_point WHERE id = ${r.id}`
      expect(rows.length).toBe(0)
      expect(await fail(signs.removeSign('RS-9999', 'dispatcher'))).toMatchObject({ status: 404 })
    })
  })

  it('rambu ikut pindah saat ruas dipecah', async () => {
    await open(async (sql) => {
      const [lon, lat] = await along(sql, 'E05', 0.8, 3)
      const r = await signs.createSign(
        { lon, lat, signType: 'speed_limit', speedLimitKmh: 20, direction: 'both' },
        'dispatcher',
      )
      const [before] = await sql<{ c: unknown }[]>`
        SELECT (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS c FROM road_point WHERE id = ${r.id}`
      await roads.createRoad(
        {
          roadCode: 'JC-01',
          roadName: 'Jalan Uji',
          kind: 'access',
          speedLimitKmh: 20,
          widthM: 15,
          twoWay: true,
          coordinates: [await along(sql, 'E05', 0.5, 150), await along(sql, 'E05', 0.5, 2)],
        },
        'dispatcher',
      )
      const [after] = await sql<{ seg: string; c: unknown }[]>`
        SELECT segment_id AS seg, (ST_AsGeoJSON(geom)::jsonb)->'coordinates' AS c FROM road_point WHERE id = ${r.id}`
      expect(after?.seg).toMatch(/^E-\d{3}$/)
      expect(after?.c).toEqual(before?.c)
      const loaded = (await loadSpeedSigns(sql)).find((s) => s.id === r.id)
      expect(loaded?.segmentId).toBe(after?.seg)
      expect(loaded?.kmh).toBe(20)
    })
  })

  it('ruas dipecah: batas speed tetap berlaku di potongan lain (searah dan berlawanan)', async () => {
    await open(async (sql) => {
      const [flon, flat] = await along(sql, 'E05', 0.2, 3)
      await signs.createSign(
        { lon: flon, lat: flat, signType: 'speed_limit', speedLimitKmh: 20, direction: 'forward' },
        'dispatcher',
      )
      const [rlon, rlat] = await along(sql, 'E05', 0.8, 3)
      await signs.createSign(
        { lon: rlon, lat: rlat, signType: 'speed_limit', speedLimitKmh: 15, direction: 'reverse' },
        'dispatcher',
      )
      await roads.createRoad(
        {
          roadCode: 'JC-01',
          roadName: 'Jalan Uji',
          kind: 'access',
          speedLimitKmh: 20,
          widthM: 15,
          twoWay: true,
          coordinates: [await along(sql, 'E05', 0.5, 150), await along(sql, 'E05', 0.5, 2)],
        },
        'dispatcher',
      )
      const [piece] = await sql<{ id: string; len: number }[]>`
        SELECT id, length_m::float8 AS len FROM road_segment
        WHERE id LIKE 'E-%' AND road_code = (SELECT road_code FROM road_segment WHERE id = 'E05')`
      const [e05] = await sql<
        { len: number }[]
      >`SELECT length_m::float8 AS len FROM road_segment WHERE id = 'E05'`
      const all = await loadSpeedSigns(sql)
      // potongan baru (sesudah titik pecah) tetap 20 searah; E05 (sebelum titik pecah) tetap 15 berlawanan
      expect(signLimit(all, piece?.id ?? '', (piece?.len ?? 0) * 0.5, 'forward')?.kmh).toBe(20)
      expect(signLimit(all, 'E05', (e05?.len ?? 0) * 0.5, 'reverse')?.kmh).toBe(15)
    })
  })
})

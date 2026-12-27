// Jalan custom dari Site Editor: gambar, pecah ruas, ubah, hapus. DB lokal di dalam withFleetRollback
// (butuh `make infra && make seed`); Redis dan ops/sim di-mock.
import type { Db } from '@fms/db'
import { dbReady, resetSeedFleetState, withFleetRollback } from '@fms/db/test-db'
import { dist, type EdgeRef, splitEdgeRefs } from '@fms/domain'
import { KEYS } from '@fms/shared'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))

const NOW = '2026-11-05T02:00:00.000Z'
const live = liveSnapshotJson()
const redisMock = {
  status: 'ready',
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (k: string) => (k === KEYS.liveSnapshot ? live : null)),
  del: vi.fn(async () => 0),
  hget: vi.fn(async (_k: string, field: string) => (field === 'speed' ? '1' : NOW)),
}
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
const service = await import('./roads.service')
const { buildRoadGraph, resetRoadGraph, routeBetween } = await import('../routes/road-graph')
const routes = await import('../routes/routes.service')
const dispatch = await import('../dispatch/dispatch.service')
const demo = await import('../demo/demo.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

afterEach(() => {
  resetRoadGraph()
  vi.clearAllMocks()
})

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withFleetRollback(async (sql) => {
    tx.current = sql
    resetRoadGraph()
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
    return e as { status: number; code: string; message: string }
  }
  throw new Error('harusnya gagal')
}

const ROAD = { roadName: 'Jalan Uji', kind: 'access' as const, speedLimitKmh: 20, widthM: 15, twoWay: true }
/** Titik kosong (> 250 m dari jalan mana pun di seed). */
const FREE_S_OF_WS: [number, number] = [116.8564, -0.6358]
const FREE_N_OF_LP01: [number, number] = [116.8387, -0.61]

async function nodeLonLat(sql: Db, id: string): Promise<[number, number]> {
  const [r] = await sql<{ lon: number; lat: number }[]>`
    SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat FROM road_node WHERE id = ${id}`
  if (!r) throw new Error(id)
  return [r.lon, r.lat]
}

/** Titik tengah ruas digeser `sideM` tegak lurus. */
async function midOf(sql: Db, id: string, sideM: number): Promise<[number, number]> {
  const g = await buildRoadGraph(sql)
  const e = g.edges.get(id)
  if (!e) throw new Error(id)
  let acc = 0
  for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1]
    const b = e.pts[i]
    if (!a || !b) continue
    const l = dist(a, b)
    if (acc + l >= e.lengthM / 2) {
      const t = (e.lengthM / 2 - acc) / l
      const x = a.x + (b.x - a.x) * t - ((b.y - a.y) / l) * sideM
      const y = a.y + (b.y - a.y) * t + ((b.x - a.x) / l) * sideM
      return g.proj.toLonLat(x, y)
    }
    acc += l
  }
  throw new Error('no mid')
}

async function routesWith(sql: Db, edge: string) {
  return sql<{ id: string; edges: EdgeRef[]; nodeIds: string[]; lengthM: number; t: string }[]>`
    SELECT id, edges, node_ids, length_m::float8 AS length_m, GeometryType(geom) AS t
    FROM route WHERE edges @> ${sql.json([{ edge }] as never)} ORDER BY id`
}

/** Gambar jalan pemecah E05: dari titik bebas 150 m di samping E05 ke tengah E05. */
async function splitE05(sql: Db, code = 'JC-01') {
  return service.createRoad(
    { ...ROAD, roadCode: code, coordinates: [await midOf(sql, 'E05', 150), await midOf(sql, 'E05', 5)] },
    'dispatcher',
  )
}

describe.skipIf(skip)('roads service', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('buat jalan dari simpul WS ke titik bebas', async () => {
    await open(async (sql) => {
      const ws = await nodeLonLat(sql, 'WS')
      const r = await service.createRoad(
        { ...ROAD, roadCode: 'JC-01', coordinates: [[ws[0] + 0.00004, ws[1]], FREE_S_OF_WS] },
        'dispatcher',
      )
      expect(r.fromNode).toBe('WS')
      expect(r.toNode).toMatch(/^N-\d{3}$/)
      expect(r.split).toEqual([])
      const [seg] = await sql<{ source: string; first: [number, number]; road: string }[]>`
        SELECT source, road_code AS road, (ST_AsGeoJSON(ST_StartPoint(geom))::jsonb)->'coordinates' AS first
        FROM road_segment WHERE id = ${r.id}`
      expect(seg?.source).toBe('editor')
      expect(seg?.road).toBe('JC-01')
      expect(seg?.first).toEqual(ws)
      expect(ops.publishOps).toHaveBeenCalledWith(expect.objectContaining({ type: 'road_changed' }))
      expect(ops.sendSim).toHaveBeenCalledWith({ cmd: 'roads_changed' })
      expect(ops.publishUi).toHaveBeenCalledWith({ type: 'site_changed', data: { kind: 'road' } })
    })
  })

  it('buat jalan yang ujungnya di tengah E05 memecah ruas', async () => {
    await open(async (sql) => {
      const before = await routesWith(sql, 'E05')
      expect(before.length).toBeGreaterThan(0)
      const [old] = await sql<{ len: number; to: string }[]>`
        SELECT length_m::float8 AS len, to_node AS to FROM road_segment WHERE id = 'E05'`
      const r = await splitE05(sql)
      expect(r.split).toEqual(['E05', 'E-001'])
      const segs = await sql<
        { id: string; from: string; to: string; road: string; source: string; len: number }[]
      >`
        SELECT id, from_node AS from, to_node AS to, road_code AS road, source, length_m::float8 AS len
        FROM road_segment WHERE id IN ('E05', 'E-001') ORDER BY id`
      const e05 = segs.find((s) => s.id === 'E05')
      const piece = segs.find((s) => s.id === 'E-001')
      expect(e05?.to).toBe(r.toNode)
      expect(piece).toMatchObject({ from: r.toNode, to: old?.to, road: 'HR-01', source: 'site' })
      expect(Math.abs((e05?.len ?? 0) + (piece?.len ?? 0) - (old?.len ?? 0))).toBeLessThan(1)
      const after = await routesWith(sql, 'E05')
      expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id))
      for (const a of after) {
        const b = before.find((x) => x.id === a.id)
        expect(a.edges).toEqual(splitEdgeRefs(b?.edges ?? [], 'E05', 'E-001'))
        expect(a.nodeIds).toContain(r.toNode)
        expect(Math.abs(a.lengthM - (b?.lengthM ?? 0))).toBeLessThan(1)
        expect(a.t).toBe('LINESTRING')
      }
    })
  })

  it('STA tidak bergeser setelah pecah ruas', async () => {
    await open(async (sql) => {
      const hr01 = (fc: Awaited<ReturnType<typeof service.roadsGeo>>) =>
        fc.sta.features
          .filter((f) => f.properties.road === 'HR-01' && f.properties.source === 'auto')
          .map((f) => ({ label: f.properties.label, c: f.geometry.coordinates }))
      const before = hr01(await service.roadsGeo())
      await splitE05(sql)
      const after = hr01(await service.roadsGeo())
      expect(after.map((p) => p.label)).toEqual(before.map((p) => p.label))
      const g = await buildRoadGraph(sql)
      for (let i = 0; i < before.length; i++) {
        const p = before[i]?.c as [number, number]
        const q = after[i]?.c as [number, number]
        expect(dist(g.proj.toXY(p[0], p[1]), g.proj.toXY(q[0], q[1]))).toBeLessThan(0.5)
      }
    })
  })

  it('rute fleet bisa memakai ruas baru', async () => {
    await open(async (sql) => {
      const lp = await nodeLonLat(sql, 'LP01')
      const r = await service.createRoad(
        { ...ROAD, roadCode: 'JC-02', coordinates: [lp, FREE_N_OF_LP01] },
        'dispatcher',
      )
      expect(r.fromNode).toBe('LP01')
      const rb = routeBetween(await buildRoadGraph(sql), 'LP01', r.toNode)
      expect(rb?.edges.map((e) => e.edge)).toContain(r.id)
    })
  })

  it('penolakan: kode dobel, terlalu pendek, ujung sama, ruas fleet aktif, jalan site', async () => {
    await open(async (sql) => {
      await resetSeedFleetState(sql)
      const ws = await nodeLonLat(sql, 'WS')
      expect(
        await fail(
          service.createRoad({ ...ROAD, roadCode: 'HR-01', coordinates: [ws, FREE_S_OF_WS] }, 'dispatcher'),
        ),
      ).toMatchObject({ status: 409, code: 'ROAD_CODE_EXISTS' })
      expect(
        await fail(
          service.createRoad(
            {
              ...ROAD,
              roadCode: 'JC-09',
              coordinates: [FREE_S_OF_WS, [FREE_S_OF_WS[0] + 0.00009, FREE_S_OF_WS[1]]],
            },
            'dispatcher',
          ),
        ),
      ).toMatchObject({ status: 400, code: 'ROAD_TOO_SHORT' })
      expect(
        await fail(
          service.createRoad(
            { ...ROAD, roadCode: 'JC-09', coordinates: [ws, FREE_S_OF_WS, [ws[0] + 0.00005, ws[1]]] },
            'dispatcher',
          ),
        ),
      ).toMatchObject({ status: 400, code: 'ROAD_SAME_ANCHOR' })
      const [f1] = await sql<{ edges: EdgeRef[] }[]>`
        SELECT r.edges FROM fleet f JOIN route r ON r.id = f.haul_route_id WHERE f.id = 'F1'`
      const edge = f1?.edges[0]?.edge as string
      expect(await fail(service.updateRoad(edge, { isActive: false }, 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'ROAD_IN_FLEET',
      })
      expect(await fail(service.removeRoad('E18', 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'ROAD_SITE',
      })
    })
  })

  it('jalan editor dipakai rute: hapus ditolak, nonaktif boleh, dispatch menolak rute lewat ruas nonaktif', async () => {
    await open(async (sql) => {
      await resetSeedFleetState(sql)
      const lp = await nodeLonLat(sql, 'LP01')
      const r = await service.createRoad(
        { ...ROAD, roadCode: 'JC-03', coordinates: [lp, FREE_N_OF_LP01] },
        'dispatcher',
      )
      const route = await routes.create('Rute uji', { from: 'LP01', via: [], to: r.toNode }, 'dispatcher')
      expect(route.edges.map((e) => e.edge)).toContain(r.id)
      expect(await fail(service.removeRoad(r.id, 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'ROAD_USED',
      })
      await service.updateRoad(r.id, { isActive: false }, 'dispatcher')
      const [seg] = await sql<
        { active: boolean }[]
      >`SELECT is_active AS active FROM road_segment WHERE id = ${r.id}`
      expect(seg?.active).toBe(false)
      expect(
        await fail(
          dispatch.createOrder({ unitId: 'DT-101', kind: 'follow_route', routeId: route.id }, 'dispatcher'),
        ),
      ).toMatchObject({ status: 409, code: 'ROUTE_ROAD_INACTIVE' })
    })
  })

  it('hapus jalan editor yang belum dipakai', async () => {
    await open(async (sql) => {
      const ws = await nodeLonLat(sql, 'WS')
      const r = await service.createRoad(
        { ...ROAD, roadCode: 'JC-04', coordinates: [ws, FREE_S_OF_WS] },
        'dispatcher',
      )
      await service.removeRoad(r.id, 'dispatcher')
      const [n] = await sql<{ seg: number; end: number; ws: number }[]>`
        SELECT (SELECT count(*)::int FROM road_segment WHERE id = ${r.id}) AS seg,
               (SELECT count(*)::int FROM road_node WHERE id = ${r.toNode}) AS end,
               (SELECT count(*)::int FROM road_node WHERE id = 'WS') AS ws`
      expect(n).toEqual({ seg: 0, end: 0, ws: 1 })
    })
  })

  it('demo reset setelah pecah ruas', async () => {
    await open(async (sql) => {
      await resetSeedFleetState(sql)
      await splitE05(sql)
      await demo.reset('dispatcher')
      const rows = await sql<{ id: string; t: string; edges: EdgeRef[] }[]>`
        SELECT id, GeometryType(geom) AS t, edges FROM route WHERE fleet_id = 'F1' ORDER BY id`
      expect(rows.length).toBe(2)
      for (const r of rows) expect(r.t).toBe('LINESTRING')
      expect(rows.some((r) => r.edges.some((e) => e.edge === 'E-001'))).toBe(true)
    })
  })
})

describe.skipIf(skip)('roads service: jangan putuskan jaringan (review akhir)', () => {
  it('nonaktif atau satu arah ruas buntu satu-satunya ke FS ditolak 409 ROAD_CUTS_OFF', async () => {
    await open(async () => {
      expect(await fail(service.updateRoad('E21', { isActive: false }, 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'ROAD_CUTS_OFF',
      })
      expect(await fail(service.updateRoad('E21', { twoWay: false }, 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'ROAD_CUTS_OFF',
      })
    })
  })

  it('demo reset setelah ruas pecahan dinonaktifkan: ruas site aktif lagi, rute F1 utuh', async () => {
    await open(async (sql) => {
      await resetSeedFleetState(sql)
      await splitE05(sql)
      await sql`UPDATE road_segment SET is_active = false WHERE id = 'E-001'`
      await demo.reset('dispatcher')
      const [seg] = await sql<
        { active: boolean }[]
      >`SELECT is_active AS active FROM road_segment WHERE id = 'E-001'`
      expect(seg?.active).toBe(true)
      const rows = await sql<{ t: string }[]>`SELECT GeometryType(geom) AS t FROM route WHERE fleet_id = 'F1'`
      for (const r of rows) expect(r.t).toBe('LINESTRING')
    })
  })
})

describe.skipIf(skip)('way point dari Site Editor', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('klik di tengah E05: ruas dipecah, simpul baru kind waypoint dengan warna, rute F tetap sama panjang', async () => {
    await open(async (sql) => {
      const before = await routesWith(sql, 'E05')
      const [lon, lat] = await midOf(sql, 'E05', 3)
      const r = await service.createNode({ lon, lat, color: 'chart-3' }, 'dispatcher')
      expect(r.id).toMatch(/^N-\d{3}$/)
      const [n] = await sql<{ kind: string; props: Record<string, unknown> }[]>`
        SELECT kind, props FROM road_node WHERE id = ${r.id}`
      expect(n?.kind).toBe('waypoint')
      expect(n?.props.color).toBe('chart-3')
      const segs = await sql<{ id: string }[]>`
        SELECT id FROM road_segment WHERE from_node = ${r.id} OR to_node = ${r.id}`
      expect(segs.length).toBe(2)
      for (const b of before) {
        const [a] = await sql<
          { lengthM: number }[]
        >`SELECT length_m::float8 AS length_m FROM route WHERE id = ${b.id}`
        expect(Math.abs((a?.lengthM ?? 0) - b.lengthM)).toBeLessThan(1)
      }
      expect(ops.publishOps).toHaveBeenCalledWith(expect.objectContaining({ type: 'road_changed' }))
    })
  })

  it('klik jauh dari road ditolak NODE_OFF_ROAD, klik di simpul ditolak NODE_EXISTS', async () => {
    await open(async (sql) => {
      const [lon, lat] = FREE_S_OF_WS
      expect(await fail(service.createNode({ lon, lat }, 'dispatcher'))).toMatchObject({
        status: 400,
        code: 'NODE_OFF_ROAD',
      })
      const [wl, wa] = await nodeLonLat(sql, 'WS')
      expect(await fail(service.createNode({ lon: wl, lat: wa }, 'dispatcher'))).toMatchObject({
        status: 409,
        code: 'NODE_EXISTS',
      })
    })
  })

  it('ganti warna saja: posisi simpul dan ruas tidak berubah, null kembali ke bawaan', async () => {
    await open(async (sql) => {
      const at = await nodeLonLat(sql, 'WS')
      await service.moveNode('WS', { color: 'chart-6' }, 'dispatcher')
      const [n] = await sql<{ props: Record<string, unknown> }[]>`SELECT props FROM road_node WHERE id = 'WS'`
      expect(n?.props.color).toBe('chart-6')
      expect(await nodeLonLat(sql, 'WS')).toEqual(at)
      await service.moveNode('WS', { color: null }, 'dispatcher')
      const [m] = await sql<{ props: Record<string, unknown> }[]>`SELECT props FROM road_node WHERE id = 'WS'`
      expect(m?.props.color).toBeUndefined()
    })
  })
})

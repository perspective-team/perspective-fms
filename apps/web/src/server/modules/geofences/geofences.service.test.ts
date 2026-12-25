// Geofence dengan kode material yang tidak ada ditolak 400 (bukan 500 dari FK).
import { type Db, destinationIdFor } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { KEYS } from '@fms/shared'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
const redisMock = {
  status: 'ready',
  hget: vi.fn(async () => '2020-03-02T02:00:00.000Z'),
  // hitung ulang rute fleet (Setting fleet): snapshot live untuk perintah truk
  get: vi.fn(async (k: string) => (k === KEYS.liveSnapshot ? liveSnapshotJson() : null)),
  set: vi.fn(async () => 'OK'),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  publishUi: vi.fn(async () => {}),
  sendSim: vi.fn(async () => {}),
}))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./geofences.service')
const { createGeofenceSchema, updateGeofenceSchema } = await import('./geofences.schema')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const SQUARE = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [116.85, -0.62],
      [116.851, -0.62],
      [116.851, -0.621],
      [116.85, -0.621],
      [116.85, -0.62],
    ],
  ] as [[number, number][]],
}

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withFleetRollback(async (sql) => {
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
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

describe.skipIf(skip)('geofences service material', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('create area muat dengan material tidak dikenal 400 MATERIAL_UNKNOWN', async () => {
    await open(async () => {
      const e = await fail(
        service.create(
          {
            name: 'Area muat uji',
            type: 'loading',
            speedLimitKmh: null,
            materialCode: 'GONE',
            loaderUnitId: null,
            isActive: true,
            urgent: false,
            urgentTarget: null,
            loadMin: null,
            geometry: SQUARE as never,
            shape: { kind: 'polygon' },
            parentId: null,
          },
          'admin',
        ),
      )
      expect(e).toMatchObject({ status: 400, code: 'MATERIAL_UNKNOWN' })
    })
  })

  it('update geofence dengan material tidak dikenal 400', async () => {
    await open(async (sql) => {
      const [g] = await sql<
        { id: string }[]
      >`SELECT id FROM geofence WHERE type = 'loading' ORDER BY id LIMIT 1`
      const e = await fail(service.update(g?.id ?? 'GF-LZ-01', { materialCode: 'GONE' }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'MATERIAL_UNKNOWN' })
    })
  })

  it('jenis hauling area dumping tersimpan, isi props lain tetap, null menghapusnya', async () => {
    await open(async (sql) => {
      const [g] = await sql<{ id: string; props: Record<string, unknown> }[]>`
        SELECT id, props FROM geofence WHERE type = 'dumping' ORDER BY id LIMIT 1`
      if (!g) throw new Error('seed tanpa area dumping')
      const props = async () =>
        (await sql<{ props: Record<string, unknown> }[]>`SELECT props FROM geofence WHERE id = ${g.id}`)[0]
          ?.props
      const { haul_type: _h, ...base } = g.props
      await service.update(g.id, { haulType: 'external' }, 'admin')
      expect(await props()).toEqual({ ...base, haul_type: 'external' })
      await service.update(g.id, { name: 'Dumping uji' }, 'admin')
      expect(await props()).toEqual({ ...base, haul_type: 'external' })
      await service.update(g.id, { haulType: null }, 'admin')
      expect(await props()).toEqual(base)
      // tipe lain tidak menyimpannya
      const [l] = await sql<
        { id: string }[]
      >`SELECT id FROM geofence WHERE type = 'loading' ORDER BY id LIMIT 1`
      await service.update(l?.id ?? '', { haulType: 'internal' }, 'admin')
      const [n] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM geofence WHERE id = ${l?.id ?? ''} AND props ? 'haul_type'`
      expect(n?.n).toBe(0)
      expect(() => updateGeofenceSchema.parse({ haulType: 'lain' })).toThrow()
    })
  })

  it('form basi (updatedAt beda) 409 GEOFENCE_STALE, versi cocok tersimpan (#21)', async () => {
    await open(async (sql) => {
      const [g] = await sql<{ id: string; updatedAt: Date }[]>`
        SELECT id, updated_at FROM geofence WHERE type = 'restricted' ORDER BY id LIMIT 1`
      if (!g) throw new Error('seed tanpa geofence restricted')
      const stale = new Date(g.updatedAt.getTime() - 60_000).toISOString()
      const e = await fail(service.update(g.id, { isActive: false, expectUpdatedAt: stale }, 'admin'))
      expect(e).toMatchObject({ status: 409, code: 'GEOFENCE_STALE' })
      const r = await service.update(
        g.id,
        { name: 'Zona uji versi', expectUpdatedAt: g.updatedAt.toISOString() },
        'admin',
      )
      expect(r.id).toBe(g.id)
      expect(typeof r.updatedAt).toBe('string')
      expect(() => updateGeofenceSchema.parse({ expectUpdatedAt: stale })).toThrow()
    })
  })

  it('area muat/buang fleet aktif: ganti tipe atau nonaktifkan 409, geometri boleh', async () => {
    await open(async (sql) => {
      const [f] = await sql<{ load: string; dump: string; name: string }[]>`
        SELECT load_geofence_id AS load, dump_geofence_id AS dump, name FROM fleet
        WHERE is_active AND load_geofence_id IS NOT NULL AND dump_geofence_id IS NOT NULL ORDER BY id LIMIT 1`
      if (!f) throw new Error('seed tanpa fleet aktif ber-area')
      for (const patch of [{ type: 'dumping' as const }, { isActive: false }]) {
        const e = await fail(service.update(f.load, patch, 'admin'))
        expect(e).toMatchObject({ status: 409, code: 'GEOFENCE_IN_FLEET' })
        expect(e.message).toContain(f.name)
      }
      expect(await fail(service.update(f.dump, { isActive: false }, 'admin'))).toMatchObject({
        code: 'GEOFENCE_IN_FLEET',
      })
      // nama dan batas speed tetap boleh
      await expect(service.update(f.load, { name: 'Area muat uji' }, 'admin')).resolves.toMatchObject({
        id: f.load,
      })
    })
  })
})

/** GeoJSON Polygon dari ekspresi SQL geometri (4326). */
async function geo(sql: Db, expr: string) {
  const [r] = await sql.unsafe<{ g: { type: 'Polygon'; coordinates: [[number, number][]] } }[]>(
    `SELECT ST_AsGeoJSON(ST_GeometryN(ST_Multi(${expr}), 1), 7)::jsonb AS g`,
  )
  if (!r) throw new Error('geometri kosong')
  return r.g
}

/** Kotak `half` m di sekitar titik pertama batas area `id`, digeser `dx` derajat bujur. */
const boxAtEdge = (id: string, half: number, dx = 0) =>
  `ST_Envelope(ST_Buffer(ST_Translate(ST_PointN(ST_ExteriorRing(ST_GeometryN((SELECT geom FROM geofence WHERE id = '${id}'), 1)), 1), ${dx}, 0)::geography, ${half})::geometry)`

const FAR_W = `ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 30)::geometry`

const front = (geometry: unknown) => ({
  name: 'Area front uji',
  type: 'loading' as const,
  parentId: null,
  speedLimitKmh: null,
  materialCode: null,
  loaderUnitId: null,
  isActive: true,
  urgent: false,
  urgentTarget: null,
  loadMin: null,
  geometry: geometry as never,
  shape: { kind: 'polygon' as const },
})

async function destOf(sql: Db, parentId: string) {
  const [r] = await sql<{ id: string; isActive: boolean }[]>`
    SELECT id, is_active FROM geofence WHERE type = 'destination' AND parent_id = ${parentId}`
  return r ?? null
}

describe.skipIf(skip)('kotak antrian', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('buat area front baru di jalan masuk: destination dibuat otomatis', async () => {
    await open(async (sql) => {
      const g = await geo(
        sql,
        `(SELECT ST_Buffer(geom::geography, 60)::geometry FROM road_node WHERE id = 'LP05')`,
      )
      const r = await service.create(front(g), 'admin')
      expect(r.destinationId).toBe(destinationIdFor(r.id))
      expect((await destOf(sql, r.id))?.id).toBe(r.destinationId)
    })
  })

  it('processor ditaruh di tengah road tanpa simpul: ruas dipecah, titik buang baru jadi titik hentinya', async () => {
    await open(async (sql) => {
      const g = await geo(
        sql,
        `(SELECT ST_Buffer(ST_LineInterpolatePoint(geom, 0.5)::geography, 30)::geometry FROM road_segment WHERE id = 'E05')`,
      )
      const before = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM road_segment`
      const r = await service.create({ ...front(g), type: 'dumping', name: 'Disposal tengah road' }, 'admin')
      const [gf] = await sql<{ nodeId: string | null; kind: string | null }[]>`
        SELECT g.node_id, n.kind FROM geofence g LEFT JOIN road_node n ON n.id = g.node_id WHERE g.id = ${r.id}`
      expect(gf?.nodeId).toMatch(/^N-\d{3}$/)
      expect(gf?.kind).toBe('dump_point')
      const after = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM road_segment`
      expect(after[0]?.n).toBe((before[0]?.n ?? 0) + 1)
    })
  })

  it('buat area kerja jauh dari jalan: destinationId null', async () => {
    await open(async (sql) => {
      const r = await service.create(front(await geo(sql, FAR_W)), 'admin')
      expect(r.destinationId).toBeNull()
    })
  })

  it('simpan D yang menimpa W: bagian dalam dipotong', async () => {
    await open(async (sql) => {
      const g = await geo(sql, boxAtEdge('GF-LZ-01', 30))
      await service.update('GF-DS-LZ-01', { geometry: g as never }, 'admin')
      const [r] = await sql<{ inside: number }[]>`
        SELECT ST_Area(ST_Intersection(d.geom, w.geom)::geography) AS inside
        FROM geofence d, geofence w WHERE d.id = 'GF-DS-LZ-01' AND w.id = 'GF-LZ-01'`
      expect(r?.inside).toBeLessThan(1)
    })
  })

  it('D lebih dari 30 m dari W ditolak', async () => {
    await open(async (sql) => {
      const g = await geo(sql, boxAtEdge('GF-LZ-01', 30, 0.001))
      const e = await fail(service.update('GF-DS-LZ-01', { geometry: g as never }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'DESTINATION_TOO_FAR' })
    })
  })

  it('D menimpa area kerja lain ditolak', async () => {
    await open(async (sql) => {
      const g = await geo(sql, boxAtEdge('GF-LZ-02', 30))
      const e = await fail(service.update('GF-DS-LZ-01', { geometry: g as never }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'DESTINATION_OVERLAP' })
    })
  })

  it('area digeser sampai kotak antrian-nya menimpa area kerja lain: ditolak, tidak ada yang tersimpan', async () => {
    await open(async (sql) => {
      // geser W sejauh jarak titik tengah kotaknya ke titik tengah area lain, jadi kotak jatuh di area itu
      const g = await geo(
        sql,
        `(SELECT ST_Translate(w.geom, ST_X(ST_Centroid(o.geom)) - ST_X(ST_Centroid(d.geom)), ST_Y(ST_Centroid(o.geom)) - ST_Y(ST_Centroid(d.geom)))
          FROM geofence w, geofence d, geofence o
          WHERE w.id = 'GF-LZ-01' AND d.id = 'GF-DS-LZ-01' AND o.id = 'GF-LZ-02')`,
      )
      const before = await sql<
        { g: string }[]
      >`SELECT ST_AsText(geom) AS g FROM geofence WHERE id IN ('GF-LZ-01', 'GF-DS-LZ-01') ORDER BY id`
      const e = await fail(service.update('GF-LZ-01', { geometry: g as never }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'DESTINATION_MOVE_OVERLAP' })
      const after = await sql<
        { g: string }[]
      >`SELECT ST_AsText(geom) AS g FROM geofence WHERE id IN ('GF-LZ-01', 'GF-DS-LZ-01') ORDER BY id`
      expect(after).toEqual(before)
    })
  })

  it('request material dinyalakan lalu dimatikan: kotak antrian lama aktif lagi dengan bentuk yang sama', async () => {
    await open(async (sql) => {
      await sql`UPDATE geofence SET material_code = COALESCE(material_code, 'OB') WHERE id = 'GF-DZ-T1'`
      const box = await destOf(sql, 'GF-DZ-T1')
      expect(box?.isActive).toBe(true)
      const shape = async () =>
        (await sql<{ g: string }[]>`SELECT ST_AsText(geom) AS g FROM geofence WHERE id = ${box?.id ?? ''}`)[0]
          ?.g
      const before = await shape()
      await service.update('GF-DZ-T1', { urgent: true }, 'admin')
      expect((await destOf(sql, 'GF-DZ-T1'))?.isActive).toBe(false)
      await service.update('GF-DZ-T1', { urgent: false }, 'admin')
      expect((await destOf(sql, 'GF-DZ-T1'))?.isActive).toBe(true)
      expect(await shape()).toBe(before)
    })
  })

  it('processor digeser: titik buang di ujung jalan masuknya ikut, ujung ruas menempel di posisi baru', async () => {
    await open(async (sql) => {
      const [nd] = await sql<{ nodeId: string; lon: number; lat: number }[]>`
        SELECT g.node_id, ST_X(n.geom)::float8 AS lon, ST_Y(n.geom)::float8 AS lat
        FROM geofence g JOIN road_node n ON n.id = g.node_id WHERE g.id = 'GF-DZ-T1'`
      expect(nd?.nodeId).toBeTruthy()
      const D = 0.0004 // ~45 m ke timur
      const g = await geo(sql, `(SELECT ST_Translate(geom, ${D}, 0) FROM geofence WHERE id = 'GF-DZ-T1')`)
      await service.update('GF-DZ-T1', { geometry: g as never, confirmRouteChange: true }, 'admin')
      const [after] = await sql<{ lon: number; lat: number }[]>`
        SELECT ST_X(geom)::float8 AS lon, ST_Y(geom)::float8 AS lat FROM road_node WHERE id = ${nd?.nodeId ?? ''}`
      expect(after?.lon).toBeCloseTo((nd?.lon ?? 0) + D, 5)
      expect(after?.lat).toBeCloseTo(nd?.lat ?? 0, 5)
      const ends = await sql<{ d: number }[]>`
        SELECT ST_Distance(CASE WHEN s.from_node = n.id THEN ST_StartPoint(s.geom) ELSE ST_EndPoint(s.geom) END::geography,
                           n.geom::geography) AS d
        FROM road_segment s JOIN road_node n ON n.id = ${nd?.nodeId ?? ''}
        WHERE s.from_node = n.id OR s.to_node = n.id`
      expect(ends.length).toBeGreaterThan(0)
      for (const e of ends) expect(e.d).toBeLessThan(0.5)
    })
  })

  it('area kerja cuma diubah bentuknya (titik tengah tetap): jalan tidak digeser', async () => {
    await open(async (sql) => {
      const [nd] = await sql<{ nodeId: string; t: string }[]>`
        SELECT g.node_id, ST_AsText(n.geom) AS t FROM geofence g JOIN road_node n ON n.id = g.node_id WHERE g.id = 'GF-DZ-T1'`
      const g = await geo(
        sql,
        `(SELECT ST_Scale(geom, 'POINT(1.02 1.02)'::geometry, ST_Centroid(geom)) FROM geofence WHERE id = 'GF-DZ-T1')`,
      )
      await service.update('GF-DZ-T1', { geometry: g as never, confirmRouteChange: true }, 'admin')
      const [after] = await sql<
        { t: string }[]
      >`SELECT ST_AsText(geom) AS t FROM road_node WHERE id = ${nd?.nodeId ?? ''}`
      expect(after?.t).toBe(nd?.t)
    })
  })

  it('ujung road tidak ikut kalau dimatikan (moveRoadEnd false) atau titiknya sudah di luar area', async () => {
    await open(async (sql) => {
      // fleet yang memakai area ini dinonaktifkan: tes ini cuma soal ujung road, bukan syarat titik henti fleet
      await sql`UPDATE fleet SET is_active = false WHERE dump_geofence_id = 'GF-DZ-T1' OR load_geofence_id = 'GF-DZ-T1'`
      const nodePos = async (id: string) =>
        (await sql<{ t: string }[]>`SELECT ST_AsText(geom) AS t FROM road_node WHERE id = ${id}`)[0]?.t
      const [gf] = await sql<{ id: string }[]>`SELECT node_id AS id FROM geofence WHERE id = 'GF-DZ-T1'`
      const nodeId = gf?.id ?? ''
      const before = await nodePos(nodeId)
      // geser ~11 m: titik masih dekat area, tapi sakelar mati = titik diam
      const g1 = await geo(sql, `(SELECT ST_Translate(geom, 0.0001, 0) FROM geofence WHERE id = 'GF-DZ-T1')`)
      await service.update(
        'GF-DZ-T1',
        { geometry: g1 as never, moveRoadEnd: false, confirmRouteChange: true },
        'admin',
      )
      expect(await nodePos(nodeId)).toBe(before)
      // titik buang sudah jauh di luar area (dipindah sendiri lewat hexagon): area digeser lagi, titik diam
      await sql`UPDATE road_node SET geom = ST_Translate(geom, 0, -0.002) WHERE id = ${nodeId}`
      await sql`UPDATE geofence SET node_id = ${nodeId} WHERE id = 'GF-DZ-T1'`
      const moved = await nodePos(nodeId)
      const g2 = await geo(sql, `(SELECT ST_Translate(geom, -0.0001, 0) FROM geofence WHERE id = 'GF-DZ-T1')`)
      await service.update('GF-DZ-T1', { geometry: g2 as never, confirmRouteChange: true }, 'admin')
      expect(await nodePos(nodeId)).toBe(moved)
    })
  })

  it('tipe D tidak bisa diubah', async () => {
    await open(async () => {
      const e = await fail(service.update('GF-DS-LZ-01', { materialCode: 'OB' }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'DESTINATION_LOCKED' })
      expect(updateGeofenceSchema.safeParse({ type: 'destination' }).success).toBe(false)
    })
  })

  it('hapus D sendiri 409', async () => {
    await open(async () => {
      expect(await fail(service.remove('GF-DS-LZ-01', 'admin'))).toMatchObject({
        status: 409,
        code: 'DESTINATION_DELETE',
      })
    })
  })

  it('hapus area kerja editor yang D-nya punya geofence_event 409, bukan 500', async () => {
    await open(async (sql) => {
      const g = await geo(
        sql,
        `(SELECT ST_Buffer(geom::geography, 60)::geometry FROM road_node WHERE id = 'LP05')`,
      )
      const r = await service.create(front(g), 'admin')
      await sql`INSERT INTO geofence_event (unit_id, geofence_id, entered_at)
                SELECT id, ${r.destinationId as string}, now() FROM unit LIMIT 1`
      expect(await fail(service.remove(r.id, 'admin'))).toMatchObject({ status: 409 })
    })
  })

  it('buat ulang dari jalan masuk mengganti geom D', async () => {
    await open(async (sql) => {
      await sql.unsafe(
        `UPDATE geofence SET geom = ST_Multi(${boxAtEdge('GF-LZ-01', 20)}) WHERE id = 'GF-DS-LZ-01'`,
      )
      expect(await service.rebuildDestination('GF-LZ-01', 'admin')).toEqual({ id: 'GF-DS-LZ-01' })
      const [r] = await sql<{ same: boolean }[]>`
        SELECT ST_Equals(geom, fms_destination_box('GF-LZ-01')) AS same FROM geofence WHERE id = 'GF-DS-LZ-01'`
      expect(r?.same).toBe(true)
    })
  })

  it('buat ulang tanpa jalan 422', async () => {
    await open(async (sql) => {
      await sql.unsafe(
        `INSERT INTO geofence (id, name, type, geom) VALUES ('GF-LZ-JAUH', 'Jauh', 'loading', ST_Multi(${FAR_W}))`,
      )
      expect(await fail(service.rebuildDestination('GF-LZ-JAUH', 'admin'))).toMatchObject({
        status: 422,
        code: 'DESTINATION_NO_ROAD',
      })
    })
  })

  it('ganti tipe W ke restricted: D dinonaktifkan', async () => {
    await open(async (sql) => {
      const g = await geo(
        sql,
        `(SELECT ST_Buffer(geom::geography, 60)::geometry FROM road_node WHERE id = 'LP05')`,
      )
      const r = await service.create(front(g), 'admin')
      await service.update(r.id, { type: 'restricted' }, 'admin')
      expect((await destOf(sql, r.id))?.isActive).toBe(false)
    })
  })

  it('gambar D manual untuk area tanpa D', async () => {
    await open(async (sql) => {
      await sql.unsafe(
        `INSERT INTO geofence (id, name, type, geom) VALUES ('GF-LZ-JAUH', 'Jauh', 'loading', ST_Multi(${FAR_W}))`,
      )
      const g = await geo(sql, boxAtEdge('GF-LZ-JAUH', 20))
      const input = {
        ...front(g),
        name: 'Destination Jauh',
        type: 'destination' as const,
        parentId: 'GF-LZ-JAUH',
      }
      expect(await service.create(input, 'admin')).toMatchObject({ id: 'GF-DS-LZ-JAUH' })
      expect(await fail(service.create(input, 'admin'))).toMatchObject({
        status: 409,
        code: 'DESTINATION_EXISTS',
      })
    })
  })

  it('kotak antrian wajib punya area kerja, dan sebaliknya', () => {
    expect(createGeofenceSchema.safeParse({ ...front(SQUARE), type: 'destination' }).success).toBe(false)
    expect(createGeofenceSchema.safeParse({ ...front(SQUARE), parentId: 'GF-LZ-01' }).success).toBe(false)
  })
})

describe.skipIf(skip)('titik henti truk pilihan admin (G-9)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  /** Area buang F1 (GF-DZ-T1, simpul DP_T1) diperluas sampai mencakup simpul DT_IN (tersambung road). */
  async function widen(sql: Db) {
    await sql`
      UPDATE geofence g SET geom = ST_Multi(ST_Union(g.geom, ST_Buffer(n.geom::geography, 10)::geometry))
      FROM road_node n WHERE g.id = 'GF-DZ-T1' AND n.id = 'DT_IN'`
  }
  const haulTo = async (sql: Db) =>
    (await sql<{ toNode: string }[]>`SELECT to_node FROM route WHERE id = 'R-F1-HAUL'`)[0]?.toNode

  it('pilih simpul lain: konfirmasi dulu, lalu titik tersimpan dan rute F1 dihitung ulang', async () => {
    await open(async (sql) => {
      await widen(sql)
      const e = await fail(service.update('GF-DZ-T1', { nodeId: 'DT_IN' }, 'admin'))
      expect(e).toMatchObject({ status: 409, code: 'GEOFENCE_ROUTE_CONFIRM' })
      expect(e.message).toContain('Fleet')
      expect(await haulTo(sql)).toBe('DP_T1')

      const r = await service.update('GF-DZ-T1', { nodeId: 'DT_IN', confirmRouteChange: true }, 'admin')
      expect(r.fleets?.updated).toContain('F1')
      expect(r.fleets?.failed).toEqual([])
      const [g] = await sql<{ nodeId: string; manual: boolean }[]>`
        SELECT node_id, (props->>'nodeManual')::boolean AS manual FROM geofence WHERE id = 'GF-DZ-T1'`
      expect(g).toEqual({ nodeId: 'DT_IN', manual: true })
      expect(await haulTo(sql)).toBe('DT_IN')
      const [ret] = await sql<{ fromNode: string }[]>`SELECT from_node FROM route WHERE id = 'R-F1-RETURN'`
      expect(ret?.fromNode).toBe('DT_IN')
      const [o] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM dispatch_order
        WHERE fleet_id = 'F1' AND status = 'sent' AND (target->>'refresh')::boolean`
      expect(o?.n).toBeGreaterThan(0)

      // kembali otomatis: simpul dump_point di dalam area dipilih lagi, rute ikut kembali
      await service.update('GF-DZ-T1', { nodeId: null, confirmRouteChange: true }, 'admin')
      const [back] = await sql<{ nodeId: string; manual: boolean | null }[]>`
        SELECT node_id, (props->>'nodeManual')::boolean AS manual FROM geofence WHERE id = 'GF-DZ-T1'`
      expect(back).toEqual({ nodeId: 'DP_T1', manual: null })
      expect(await haulTo(sql)).toBe('DP_T1')
    })
  }, 30_000)

  it('simpul jauh dari area 400, simpul tidak tersambung road 422, tipe lain 400', async () => {
    await open(async (sql) => {
      expect(await fail(service.update('GF-DZ-T1', { nodeId: 'ROM' }, 'admin'))).toMatchObject({
        status: 400,
        code: 'GEOFENCE_NODE_FAR',
      })
      await sql`
        INSERT INTO road_node (id, kind, name, geom)
        SELECT 'ZZ01', 'junction', 'Pulau', ST_Translate(geom, 0.00005, 0) FROM road_node WHERE id = 'DP_T1'`
      expect(
        await fail(service.update('GF-DZ-T1', { nodeId: 'ZZ01', confirmRouteChange: true }, 'admin')),
      ).toMatchObject({ status: 422, code: 'GEOFENCE_NODE_NO_ROUTE' })
      const [r] = await sql<
        { id: string }[]
      >`SELECT id FROM geofence WHERE type = 'restricted' ORDER BY id LIMIT 1`
      expect(await fail(service.update(r?.id as string, { nodeId: 'DP_T1' }, 'admin'))).toMatchObject({
        status: 400,
        code: 'GEOFENCE_NODE_TYPE',
      })
    })
  }, 30_000)
})

describe('schema titik henti', () => {
  it('nodeId boleh null (otomatis), confirmRouteChange saja tidak dihitung perubahan', () => {
    expect(updateGeofenceSchema.safeParse({ nodeId: null }).success).toBe(true)
    expect(updateGeofenceSchema.safeParse({ nodeId: 'DT_IN' }).success).toBe(true)
    expect(updateGeofenceSchema.safeParse({ nodeId: 'dt in' }).success).toBe(false)
    expect(updateGeofenceSchema.safeParse({ confirmRouteChange: true }).success).toBe(false)
  })
})

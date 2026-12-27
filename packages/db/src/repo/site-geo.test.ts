// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withFleetRollback.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withFleetRollback } from '../test-db'
import {
  destinationIdFor,
  fillGeofenceNode,
  loadRoadNodes,
  loadRoadSegments,
  loadSpeedSigns,
  upsertDestinationBox,
} from './site-geo'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

async function bufferAtNode(sql: Db, id: string, type: string, node: string, r: number) {
  await sql`
    INSERT INTO geofence (id, name, type, geom)
    SELECT ${id}, ${id}, ${type}, ST_Multi(ST_Buffer(geom::geography, ${r})::geometry)
    FROM road_node WHERE id = ${node}`
}

async function nodeOf(sql: Db, id: string) {
  const [row] = await sql<{ nodeId: string | null }[]>`SELECT node_id FROM geofence WHERE id = ${id}`
  return row?.nodeId ?? null
}

describe.skipIf(skip)('fillGeofenceNode', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('area buang dan muat dapat simpul jalan di dalamnya', async () => {
    await withFleetRollback(async (sql) => {
      await bufferAtNode(sql, 'GF-DZ-UJI', 'dumping', 'DP_T2', 60)
      expect(await fillGeofenceNode(sql, 'GF-DZ-UJI')).toBe('DP_T2')
      expect(await nodeOf(sql, 'GF-DZ-UJI')).toBe('DP_T2')
      await bufferAtNode(sql, 'GF-LZ-UJI', 'loading', 'LP05', 60)
      expect(await fillGeofenceNode(sql, 'GF-LZ-UJI')).toBe('LP05')
    })
  })

  it('jauh dari jalan: tanpa simpul', async () => {
    await withFleetRollback(async (sql) => {
      await sql`
        INSERT INTO geofence (id, name, type, node_id, geom)
        VALUES ('GF-DZ-JAUH', 'Jauh', 'dumping', 'DP_T2',
                ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 30)::geometry))`
      expect(await fillGeofenceNode(sql, 'GF-DZ-JAUH')).toBeNull()
      expect(await nodeOf(sql, 'GF-DZ-JAUH')).toBeNull()
    })
  })

  it('tipe lain tidak disentuh', async () => {
    await withFleetRollback(async (sql) => {
      await bufferAtNode(sql, 'GF-RZ-UJI', 'restricted', 'DP_T2', 60)
      await sql`UPDATE geofence SET node_id = 'ROM' WHERE id = 'GF-RZ-UJI'`
      expect(await fillGeofenceNode(sql, 'GF-RZ-UJI')).toBeNull()
      expect(await nodeOf(sql, 'GF-RZ-UJI')).toBe('ROM')
    })
  })
})

async function countDest(sql: Db, parentId: string) {
  const [row] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM geofence WHERE type = 'destination' AND parent_id = ${parentId}`
  return row?.n ?? 0
}

describe.skipIf(skip)('kotak destination', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('destinationIdFor memakai ekor ID parent', () => {
    expect(destinationIdFor('GF-LZ-01')).toBe('GF-DS-LZ-01')
    expect(destinationIdFor('GF-DZ-ROM')).toBe('GF-DS-DZ-ROM')
  })

  it('seed: area front dan disposal punya kotak destination di luar area, menempel jalan masuk', async () => {
    await withFleetRollback(async (sql) => {
      const rows = await sql<{ id: string; parentId: string; inside: number; gap: number }[]>`
        SELECT d.id, d.parent_id,
               ST_Area(ST_Intersection(d.geom, w.geom)::geography) AS inside,
               ST_Distance(d.geom::geography, w.geom::geography) AS gap
        FROM geofence d JOIN geofence w ON w.id = d.parent_id WHERE d.type = 'destination'`
      expect(rows.map((r) => r.parentId)).toEqual(
        expect.arrayContaining(['GF-LZ-01', 'GF-DZ-T1', 'GF-DZ-ROM']),
      )
      for (const r of rows) {
        expect(r.id).toBe(destinationIdFor(r.parentId))
        expect(r.inside).toBeLessThan(1)
        expect(r.gap).toBeLessThan(1)
      }
    })
  })

  it('upsertDestinationBox: jauh dari jalan = null, tidak ada baris', async () => {
    await withFleetRollback(async (sql) => {
      await sql`
        INSERT INTO geofence (id, name, type, geom)
        VALUES ('GF-LZ-JAUH', 'Jauh', 'loading',
                ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 30)::geometry))`
      expect(await upsertDestinationBox(sql, 'GF-LZ-JAUH')).toBeNull()
      expect(await countDest(sql, 'GF-LZ-JAUH')).toBe(0)
    })
  })

  it('upsertDestinationBox: area baru di simpul LP05 dapat kotak, panggilan kedua mengganti geom (tetap 1 baris)', async () => {
    await withFleetRollback(async (sql) => {
      await bufferAtNode(sql, 'GF-LZ-UJI', 'loading', 'LP05', 60)
      expect(await upsertDestinationBox(sql, 'GF-LZ-UJI')).toBe('GF-DS-LZ-UJI')
      await sql`UPDATE geofence SET geom = ST_Multi(ST_Buffer(geom::geography, 1)::geometry) WHERE id = 'GF-DS-LZ-UJI'`
      expect(await upsertDestinationBox(sql, 'GF-LZ-UJI')).toBe('GF-DS-LZ-UJI')
      expect(await countDest(sql, 'GF-LZ-UJI')).toBe(1)
      const [eq] = await sql<{ same: boolean; name: string }[]>`
        SELECT ST_Equals(geom, fms_destination_box('GF-LZ-UJI')) AS same, name FROM geofence WHERE id = 'GF-DS-LZ-UJI'`
      expect(eq?.same).toBe(true)
      expect(eq?.name).toBe('Destination GF-LZ-UJI')
    })
  })

  it('CHECK: destination tanpa parent dan tipe lain dengan parent ditolak', async () => {
    const box = BOX_SQL
    await expect(
      withFleetRollback((sql) =>
        sql.unsafe(
          `INSERT INTO geofence (id, name, type, geom) VALUES ('GF-DS-X', 'x', 'destination', ${box})`,
        ),
      ),
    ).rejects.toThrow(/geofence_destination_parent_check/)
    await expect(
      withFleetRollback((sql) =>
        sql.unsafe(
          `INSERT INTO geofence (id, name, type, parent_id, geom) VALUES ('GF-RZ-X', 'x', 'restricted', 'GF-LZ-01', ${box})`,
        ),
      ),
    ).rejects.toThrow(/geofence_destination_parent_check/)
    await expect(
      withFleetRollback((sql) =>
        sql.unsafe(
          `INSERT INTO geofence (id, name, type, parent_id, geom) VALUES ('GF-DS-X2', 'x', 'destination', 'GF-LZ-01', ${box})`,
        ),
      ),
    ).rejects.toThrow(/geofence_destination_parent_key/)
  })
})

const BOX_SQL = 'ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 10)::geometry)'

describe.skipIf(skip)('jalan dari DB', () => {
  it('ruas seed bersumber site dan aktif', async () => {
    await withFleetRollback(async (sql) => {
      const rows = await loadRoadSegments(sql)
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) {
        expect(r.source).toBe('site')
        expect(r.isActive).toBe(true)
      }
      const nodes = await loadRoadNodes(sql)
      expect(nodes.every((n) => n.source === 'site')).toBe(true)
    })
  })

  it('loadSpeedSigns: cuma rambu batas speed aktif di ruas aktif', async () => {
    await withFleetRollback(async (sql) => {
      await sql`DELETE FROM road_point WHERE kind = 'sign'`
      await sql`
        INSERT INTO road_point (id, kind, segment_id, offset_m, direction, sign_type, speed_limit_kmh, geom)
        SELECT v.id, 'sign', 'E02', 40, 'both', v.t, v.k, ST_LineInterpolatePoint(s.geom, 0.1)
        FROM road_segment s, (VALUES ('RS-T1', 'speed_limit', 25), ('RS-T2', 'stop', NULL)) v(id, t, k)
        WHERE s.id = 'E02'`
      expect(await loadSpeedSigns(sql)).toEqual([
        { id: 'RS-T1', segmentId: 'E02', offsetM: 40, direction: 'both', kmh: 25 },
      ])
      await sql`UPDATE road_segment SET is_active = false WHERE id = 'E02'`
      expect(await loadSpeedSigns(sql)).toEqual([])
      await sql`UPDATE road_segment SET is_active = true WHERE id = 'E02'`
      await sql`UPDATE road_point SET is_active = false WHERE id = 'RS-T1'`
      expect(await loadSpeedSigns(sql)).toEqual([])
    })
  })
})

// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withRollback.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withRollback } from '../test-db'
import { fillGeofenceNode } from './site-geo'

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
    await withRollback(async (sql) => {
      await bufferAtNode(sql, 'GF-DZ-UJI', 'dumping', 'DP_T2', 60)
      expect(await fillGeofenceNode(sql, 'GF-DZ-UJI')).toBe('DP_T2')
      expect(await nodeOf(sql, 'GF-DZ-UJI')).toBe('DP_T2')
      await bufferAtNode(sql, 'GF-LZ-UJI', 'loading', 'LP05', 60)
      expect(await fillGeofenceNode(sql, 'GF-LZ-UJI')).toBe('LP05')
    })
  })

  it('jauh dari jalan: tanpa simpul', async () => {
    await withRollback(async (sql) => {
      await sql`
        INSERT INTO geofence (id, name, type, node_id, geom)
        VALUES ('GF-DZ-JAUH', 'Jauh', 'dumping', 'DP_T2',
                ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 30)::geometry))`
      expect(await fillGeofenceNode(sql, 'GF-DZ-JAUH')).toBeNull()
      expect(await nodeOf(sql, 'GF-DZ-JAUH')).toBeNull()
    })
  })

  it('tipe lain tidak disentuh', async () => {
    await withRollback(async (sql) => {
      await bufferAtNode(sql, 'GF-RZ-UJI', 'restricted', 'DP_T2', 60)
      await sql`UPDATE geofence SET node_id = 'ROM' WHERE id = 'GF-RZ-UJI'`
      expect(await fillGeofenceNode(sql, 'GF-RZ-UJI')).toBeNull()
      expect(await nodeOf(sql, 'GF-RZ-UJI')).toBe('ROM')
    })
  })
})

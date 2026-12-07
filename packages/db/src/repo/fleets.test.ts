// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withRollback.
import type { FleetCalibration } from '@fms/shared'
import { masterFiles, siteFiles } from '@fms/shared/master'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db, DbTx } from '../client'
import { asRootDb, dbReady, resetSeedFleetState, withRollback } from '../test-db'
import { insertBreakdown } from './breakdowns'
import {
  deleteFleet,
  type FleetRouteWrite,
  fleetUsage,
  getFleet,
  insertFleet,
  loadFleetWorld,
  nextFleetId,
  rebuildRouteGeom,
  restoreSeedFleets,
  upsertFleetRoute,
} from './fleets'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const AT = new Date('2026-11-08T01:00:00Z')

const seedFleets = masterFiles.fleets()
const seedRoutes = siteFiles.routes()
const f5 = seedFleets.find((f) => f.id === 'F5')
if (!f5) throw new Error('F5 tidak ada di fleets.json')
const calibration = f5.calibration as unknown as FleetCalibration

type GeoFeature = { properties: Record<string, unknown> }
const loadAreas = (siteFiles.geofences().features as GeoFeature[])
  .filter((f) => f.properties.type === 'loading')
  .map((f) => ({
    id: String(f.properties.id),
    materialCode: (f.properties.material as string) ?? null,
    loaderUnitId: (f.properties.loader_unit_id as string) ?? null,
  }))

/** Kode fleet baru di tes ini (F6 di DB seed bersih; lebih besar kalau e2e sudah meninggalkan fleet buatan). */
let NEW = 'F6'

/** Kondisi seed (fleet aktif + assignment) lalu kode fleet berikutnya. */
async function prepare(sql: Db) {
  await resetSeedFleetState(sql)
  NEW = await nextFleetId(sql)
}

/** Rute fleet baru = salinan rute F5 (edges + geometri tersimpan). */
async function f6Routes(sql: Db): Promise<FleetRouteWrite[]> {
  const rows = await sql<
    {
      id: string
      fromNode: string
      toNode: string
      nodeIds: string[]
      edges: FleetRouteWrite['edges']
      lengthM: number
      geometry: { coordinates: [number, number][] }
    }[]
  >`SELECT id, from_node, to_node, node_ids, edges, length_m, ST_AsGeoJSON(geom)::jsonb AS geometry
    FROM route WHERE id IN ('R-F5-HAUL', 'R-F5-RETURN') ORDER BY id`
  return rows.map((r) => {
    const kind = r.id.endsWith('HAUL') ? 'haul' : 'return'
    return {
      id: kind === 'haul' ? `R-${NEW}-HAUL` : `R-${NEW}-RETURN`,
      name: kind === 'haul' ? `${NEW} angkut` : `${NEW} kembali`,
      kind,
      fleetId: NEW,
      fromNode: r.fromNode,
      toNode: r.toNode,
      nodeIds: r.nodeIds,
      edges: r.edges,
      lengthM: r.lengthM,
      coordinates: r.geometry.coordinates,
    }
  })
}

async function createF6(sql: Db, over: { name?: string; isActive?: boolean } = {}) {
  for (const r of await f6Routes(sql)) await upsertFleetRoute(sql, r, null)
  await insertFleet(sql, {
    id: NEW,
    name: over.name ?? 'Fleet Uji',
    loaderUnitId: 'EX-05',
    materialCode: 'COAL',
    loadGeofenceId: 'GF-LZ-05',
    dumpGeofenceId: 'GF-DZ-ROM',
    isActive: over.isActive ?? false,
    calibration,
    actor: null,
    at: AT,
  })
}

const savepoint = (sql: Db, fn: (s: Db) => Promise<unknown>) =>
  (sql as unknown as DbTx).savepoint((s) => fn(s as unknown as Db))

const constraintOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return (e as { constraint_name?: string }).constraint_name ?? String(e)
  }
  return null
}

describe.skipIf(skip)('repo fleet', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('loadFleetWorld membaca fleet, rute, assignment, payload', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      const w = await loadFleetWorld(sql)
      expect(w.fleets.map((f) => f.id)).toEqual(expect.arrayContaining(['F1', 'F2', 'F3', 'F4', 'F5']))
      const f1 = w.fleets.find((f) => f.id === 'F1')
      expect(f1?.loadNode).toBe('LP01')
      expect(f1?.dumpNode).toBe('DP_T1')
      expect(f1?.haul.edges).toEqual(seedRoutes.find((r) => r.id === 'R-F1-HAUL')?.edges)
      expect(w.assignments['DT-101']).toBe('F1')
      expect(w.assignments['DT-305']).toBeNull()
      expect(w.payloads['HD785-7']?.OB).toBe(40)
      expect(w.fleets.find((f) => f.id === 'F5')?.active).toBe(false)
      expect(w.dumpOverrides?.['DT-101']).toBeUndefined()
    })
  })

  it('loadFleetWorld memuat titik buang khusus truk (simpul geofence)', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      await sql`UPDATE fleet_assignment SET dump_geofence_id = 'GF-DZ-B1'
                WHERE unit_id = 'DT-101' AND ended_at IS NULL`
      const w = await loadFleetWorld(sql)
      expect(w.dumpOverrides?.['DT-101']).toBe('DP_B1')
    })
  })

  it('loadFleetWorld ikut memuat jalan untuk graf simulator', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      const w = await loadFleetWorld(sql)
      expect(w.roads?.edges.length).toBe(21)
      expect(w.roads?.edges.find((e) => e.id === 'E01')?.active).toBe(true)
      expect(w.roads?.nodes.find((n) => n.id === 'ROM')?.coordinates).toHaveLength(2)
      const ids = new Set(w.roads?.edges.map((e) => e.id))
      for (const f of w.fleets)
        for (const r of [...f.haul.edges, ...f.ret.edges]) expect(ids.has(r.edge), r.edge).toBe(true)
    })
  })

  it('loadFleetWorld ikut memuat rambu batas speed', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      await sql`DELETE FROM road_point WHERE kind = 'sign'`
      expect((await loadFleetWorld(sql)).roads?.signs).toEqual([])
      await sql`
        INSERT INTO road_point (id, kind, segment_id, offset_m, direction, sign_type, speed_limit_kmh, geom)
        SELECT 'RS-T1', 'sign', 'E02', 50, 'forward', 'speed_limit', 25, ST_LineInterpolatePoint(geom, 0.1)
        FROM road_segment WHERE id = 'E02'`
      expect((await loadFleetWorld(sql)).roads?.signs).toEqual([
        { id: 'RS-T1', segmentId: 'E02', offsetM: 50, direction: 'forward', kmh: 25 },
      ])
    })
  })

  it('fleet baru F6: kode, rute, percakapan, dimuat simulator', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      const [max] = await sql<{ n: number }[]>`
        SELECT coalesce(max(substring(id FROM 2)::int), 0)::int AS n FROM fleet WHERE id ~ '^F[0-9]+$'`
      expect(NEW).toBe(`F${(max?.n ?? 0) + 1}`)
      await createF6(sql)
      expect(await nextFleetId(sql)).toBe(`F${Number(NEW.slice(1)) + 1}`)
      const geo = await sql<{ id: string; t: string }[]>`
        SELECT id, GeometryType(geom) AS t FROM route WHERE fleet_id = ${NEW} ORDER BY id`
      expect(geo).toEqual([
        { id: `R-${NEW}-HAUL`, t: 'LINESTRING' },
        { id: `R-${NEW}-RETURN`, t: 'LINESTRING' },
      ])
      const [conv] = await sql<
        { title: string }[]
      >`SELECT title FROM conversation WHERE id = ${`broadcast:${NEW}`}`
      expect(conv?.title).toBe('Fleet Uji')
      const w = await loadFleetWorld(sql)
      expect(w.fleets.find((f) => f.id === NEW)?.dumpNode).toBe('ROM')
      const rec = await getFleet(sql, NEW)
      expect(rec?.haulRouteId).toBe(`R-${NEW}-HAUL`)
      expect(rec?.calibration.cycle_time_min_no_queue).toBe(calibration.cycle_time_min_no_queue)
    })
  })

  it('index unik menolak excavator, area muat, dan nama ganda', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      for (const r of await f6Routes(sql)) await upsertFleetRoute(sql, r, null)
      const base = {
        materialCode: 'COAL',
        dumpGeofenceId: 'GF-DZ-ROM',
        isActive: true,
        calibration,
        actor: null,
        at: AT,
      }
      expect(
        await constraintOf(
          savepoint(sql, (s) =>
            insertFleet(s as unknown as Db, {
              ...base,
              id: NEW,
              name: 'Uji A',
              loaderUnitId: 'EX-01',
              loadGeofenceId: null,
            }),
          ),
        ),
      ).toBe('fleet_active_loader_key')
      expect(
        await constraintOf(
          savepoint(sql, (s) =>
            insertFleet(s as unknown as Db, {
              ...base,
              id: NEW,
              name: 'Uji B',
              loaderUnitId: 'EX-05',
              loadGeofenceId: 'GF-LZ-01',
            }),
          ),
        ),
      ).toBe('fleet_active_load_area_key')
      expect(
        await constraintOf(
          savepoint(sql, (s) =>
            insertFleet(s as unknown as Db, {
              ...base,
              id: NEW,
              name: 'fleet ex-01',
              isActive: false,
              loaderUnitId: 'EX-05',
              loadGeofenceId: 'GF-LZ-05',
            }),
          ),
        ),
      ).toBe('fleet_name_key')
    })
  })

  it('fleetUsage dan deleteFleet', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      const u1 = await fleetUsage(sql, 'F1')
      expect(u1.cycles).toBeGreaterThan(0)
      expect(u1.openTrucks).toBe(7)
      await createF6(sql)
      expect(await fleetUsage(sql, NEW)).toEqual({
        openTrucks: 0,
        cycles: 0,
        assignments: 0,
        orders: 0,
        suggestions: 0,
        messages: 0,
      })
      await deleteFleet(sql, NEW)
      const [n] = await sql<{ f: number; r: number; c: number }[]>`
        SELECT (SELECT count(*)::int FROM fleet WHERE id = ${NEW}) AS f,
               (SELECT count(*)::int FROM route WHERE id IN (${`R-${NEW}-HAUL`}, ${`R-${NEW}-RETURN`})) AS r,
               (SELECT count(*)::int FROM conversation WHERE id = ${`broadcast:${NEW}`}) AS c`
      expect(n).toEqual({ f: 0, r: 0, c: 0 })
    })
  })

  it('restoreSeedFleets mengembalikan F1 sampai F5 dan menonaktifkan fleet buatan', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      await sql`UPDATE fleet SET name = 'Fleet Barat', dump_geofence_id = 'GF-DZ-T2', calibration = '{}' WHERE id = 'F2'`
      await sql`UPDATE route SET edges = '[]' WHERE id = 'R-F2-HAUL'`
      await createF6(sql, { name: 'Fleet EX-02', isActive: true })
      await sql`UPDATE geofence SET material_code = 'OB' WHERE id = 'GF-LZ-05'`

      const res = await restoreSeedFleets(sql, {
        fleets: seedFleets,
        routes: seedRoutes,
        loadAreas,
        actor: 'dispatcher',
        at: AT,
      })
      expect(res).toEqual({ deactivated: [NEW], renamed: [NEW] })
      const f2 = await getFleet(sql, 'F2')
      const want = seedFleets.find((f) => f.id === 'F2')
      expect(f2?.name).toBe(want?.name)
      expect(f2?.dumpGeofenceId).toBe(want?.dump_geofence)
      expect(f2?.isActive).toBe(true)
      expect(f2?.calibration).toEqual(want?.calibration)
      const [haul] = await sql<{ edges: unknown; t: string }[]>`
        SELECT edges, GeometryType(geom) AS t FROM route WHERE id = 'R-F2-HAUL'`
      expect(haul?.edges).toEqual(seedRoutes.find((r) => r.id === 'R-F2-HAUL')?.edges)
      expect(haul?.t).toBe('LINESTRING')
      const f6 = await getFleet(sql, NEW)
      expect(f6?.isActive).toBe(false)
      expect(f6?.name).toBe(`Fleet EX-02 (${NEW})`)
      const [gf] = await sql<
        { materialCode: string }[]
      >`SELECT material_code FROM geofence WHERE id = 'GF-LZ-05'`
      expect(gf?.materialCode).toBe('COAL')
      const [conv] = await sql<{ title: string }[]>`SELECT title FROM conversation WHERE id = 'broadcast:F2'`
      expect(conv?.title).toBe(want?.name)
    })
  })

  it('restoreSeedFleets menutup penggantian excavator yang masih terbuka dan mengembalikan alat muat', async () => {
    await withRollback(async (sql) => {
      await prepare(sql)
      const bd = await insertBreakdown(sql, {
        unitId: 'EX-02',
        operatorId: null,
        categoryCode: 'B01',
        description: null,
        source: 'dispatcher',
        locationLabel: null,
        lon: null,
        lat: null,
        reportedAt: AT,
      })
      await sql`UPDATE geofence SET loader_unit_id = NULL WHERE id = 'GF-LZ-05'`
      await sql`UPDATE geofence SET loader_unit_id = 'EX-05' WHERE id = 'GF-LZ-02'`
      await sql`UPDATE fleet SET loader_unit_id = 'EX-05' WHERE id = 'F2'`
      await sql`INSERT INTO loader_replacement (breakdown_id, fleet_id, broken_unit_id, replacement_unit_id,
                                                freed_area_ids, prev_calibration)
                VALUES (${bd}, 'F2', 'EX-02', 'EX-05', '{GF-LZ-05}', '{}'::jsonb)`

      await restoreSeedFleets(sql, { fleets: seedFleets, routes: seedRoutes, loadAreas, actor: null, at: AT })
      expect((await getFleet(sql, 'F2'))?.loaderUnitId).toBe('EX-02')
      const areas = await sql<{ id: string; loaderUnitId: string | null }[]>`
        SELECT id, loader_unit_id FROM geofence WHERE id IN ('GF-LZ-02', 'GF-LZ-05') ORDER BY id`
      expect(areas).toEqual([
        { id: 'GF-LZ-02', loaderUnitId: 'EX-02' },
        { id: 'GF-LZ-05', loaderUnitId: 'EX-05' },
      ])
      const [lr] = await sql<{ returnedAt: Date | null }[]>`
        SELECT returned_at FROM loader_replacement WHERE breakdown_id = ${bd}`
      expect(lr?.returnedAt).toEqual(AT)
    })
  })

  it('rebuildRouteGeom: semua rute jadi LineString', async () => {
    await withRollback(async (sql) => {
      expect(await rebuildRouteGeom(sql)).toBe(0)
    })
  })

  it('asRootDb: begin berjalan di savepoint transaksi tes', async () => {
    await withRollback(async (sql) => {
      const root = asRootDb(sql)
      const n = await root.begin(async (s) => {
        await s`UPDATE fleet SET name = 'Savepoint Uji' WHERE id = 'F5'`
        const [r] = await s<{ name: string }[]>`SELECT name FROM fleet WHERE id = 'F5'`
        return r?.name
      })
      expect(n).toBe('Savepoint Uji')
    })
  })
})

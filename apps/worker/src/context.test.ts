// reloadMaterials (DB, di dalam withRollback) + payloadFor / defaultMaterialCode (tanpa DB),
// rebuildDumpPoints (tanpa DB) + Dispatch.reloadFleets (DB, baca saja).
import { createDb, type GeofenceRow } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { headingDeg, type XY } from '@fms/domain'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  type Ctx,
  defaultMaterialCode,
  loadContext,
  type MaterialInfo,
  payloadFor,
  rebuildDumpPoints,
  reloadMaterials,
  reloadRoads,
} from './context'
import { Dispatch } from './dispatch'
import type { DbWriter } from './writer'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const mat = (code: string, kind: 'waste' | 'product', sort: number): MaterialInfo => ({
  code,
  name: code,
  kind,
  unit: kind === 'waste' ? 'BCM' : 'TON',
  densityTPerBcm: null,
  color: 'chart-1',
  sort,
  isActive: true,
  updatedAt: null,
  updatedBy: null,
})

describe('payloadFor', () => {
  it('fallback payload pertama model, peringatan sekali per pasangan', () => {
    const warn = vi.fn()
    const ctx = {
      materials: new Map(),
      payloads: [{ modelId: 'HD785-7', materialCode: 'OB', payload: 40 }],
      log: { warn },
    } as unknown as Ctx
    expect(payloadFor(ctx, 'HD785-7', 'OB')).toBe(40)
    expect(payloadFor(ctx, 'HD785-7', 'COAL')).toBe(40)
    expect(payloadFor(ctx, 'HD785-7', 'COAL')).toBe(40)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      { modelId: 'HD785-7', materialCode: 'COAL', source: 'model_first' },
      expect.any(String),
    )
  })

  it('defaultMaterialCode: waste utama', () => {
    const ctx = {
      materials: new Map([
        ['COAL', mat('COAL', 'product', 1)],
        ['OB', mat('OB', 'waste', 2)],
      ]),
    } as unknown as Ctx
    expect(defaultMaterialCode(ctx)).toBe('OB')
  })

  it('defaultMaterialCode tanpa waste: material pertama urut sort', () => {
    const ctx = {
      materials: new Map([
        ['SAP', mat('SAP', 'product', 3)],
        ['LIM', mat('LIM', 'product', 2)],
      ]),
    } as unknown as Ctx
    expect(defaultMaterialCode(ctx)).toBe('LIM')
  })
})

describe.skipIf(skip)('reloadMaterials', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('material + payload baru langsung dipakai', async () => {
    await withRollback(async (sql) => {
      await sql`INSERT INTO material (code, name, unit, kind, sort, color) VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3')`
      await sql`INSERT INTO model_payload (model_id, material_code, payload) VALUES ('HD785-7', 'KAPUR', 33)`
      const warn = vi.fn()
      const ctx = { materials: new Map(), payloads: [], log: { warn } } as unknown as Ctx
      await reloadMaterials(sql, ctx)
      expect(ctx.materials.get('KAPUR')?.kind).toBe('product')
      expect(payloadFor(ctx, 'HD785-7', 'KAPUR')).toBe(33)
      expect(warn).not.toHaveBeenCalled()
    })
  })
})

const gf = (id: string, type: GeofenceRow['type'], nodeId: string | null): GeofenceRow => ({
  id,
  name: id,
  type,
  parentId: null,
  speedLimitKmh: null,
  materialCode: null,
  loaderUnitId: null,
  nodeId,
  isActive: true,
  props: {},
  geometry: { type: 'MultiPolygon', coordinates: [] },
  updatedAt: new Date(0),
})

describe('rebuildDumpPoints', () => {
  it('mengisi ulang Map yang sama dari geofence dumping bersimpul', () => {
    const nodes = new Map<string, XY>([
      ['DP_T1', { x: 1, y: 1 }],
      ['DP_T2', { x: 2, y: 2 }],
      ['LP01', { x: 3, y: 3 }],
    ])
    const dumpPoints = new Map<string, XY>([['LAMA', { x: 9, y: 9 }]])
    const ctx = {
      geofenceRows: [
        gf('GF-DZ-T1', 'dumping', 'DP_T1'),
        gf('GF-DZ-X', 'dumping', 'DP_T2'),
        gf('GF-LZ-01', 'loading', 'LP01'),
      ],
      nodes,
      dumpPoints,
    }
    rebuildDumpPoints(ctx)
    expect(ctx.dumpPoints).toBe(dumpPoints)
    expect([...dumpPoints.keys()].sort()).toEqual(['GF-DZ-T1', 'GF-DZ-X'])
    const x = ctx.geofenceRows[1]
    if (x) x.nodeId = null
    rebuildDumpPoints(ctx)
    expect([...dumpPoints.keys()]).toEqual(['GF-DZ-T1'])
  })
})

describe.skipIf(skip)('Dispatch.reloadFleets', () => {
  it('sinkron penuh: fleet yang tidak ada di DB keluar dari memori', async () => {
    const sql = createDb(process.env.DATABASE_URL ?? 'postgres://fms:fms_dev_pw@localhost:5433/fms', {
      max: 1,
    })
    try {
      const fleets = new Map<string, unknown>([['F99', { id: 'F99' }]]) as Ctx['fleets']
      const ctx = { fleets } as unknown as Ctx
      const d = new Dispatch(ctx, sql, {} as DbWriter, () => {})
      await d.reloadFleets()
      expect(ctx.fleets).toBe(fleets)
      expect(fleets.has('F99')).toBe(false)
      for (const id of ['F1', 'F2', 'F3', 'F4', 'F5']) expect(fleets.has(id)).toBe(true)
    } finally {
      await sql.end()
    }
  })
})

describe.skipIf(skip)('reloadRoads', () => {
  it('ruas editor baru dipakai roadLimit; dinonaktifkan lalu dimuat ulang tidak lagi', async () => {
    await withRollback(async (sql) => {
      const ctx = await loadContext(sql)
      // jalan lurus 300 m di selatan WS, jauh dari jalan site
      await sql`INSERT INTO road_node (id, kind, name, source, geom) VALUES
        ('N-901', 'junction', 'Uji A', 'editor', ST_SetSRID(ST_MakePoint(116.8564, -0.6345), 4326)),
        ('N-902', 'junction', 'Uji B', 'editor', ST_SetSRID(ST_MakePoint(116.8564, -0.6372), 4326))`
      await sql`INSERT INTO road_segment (id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh,
                                          width_m, source, geom)
        VALUES ('E-901', 'JC-91', 'Jalan Uji', 'N-901', 'N-902', 'access', 300, 17, 15, 'editor',
                ST_SetSRID(ST_MakeLine(ST_MakePoint(116.8564, -0.6345), ST_MakePoint(116.8564, -0.6372)), 4326))`
      const mid = ctx.proj.toXY(116.8564, -0.63585)
      expect(ctx.interpreter.roadLimit(mid)?.ref).not.toBe('E-901')
      await reloadRoads(sql, ctx)
      expect(ctx.interpreter.roadLimit(mid)).toEqual({ kmh: 17, ref: 'E-901', segmentId: 'E-901' })
      expect(ctx.nodes.has('N-902')).toBe(true)
      expect(ctx.locator.describe(116.8564, -0.63585).segmentId).toBe('E-901')
      await sql`UPDATE road_segment SET is_active = false WHERE id = 'E-901'`
      await reloadRoads(sql, ctx)
      expect(ctx.interpreter.roadLimit(mid)?.ref).not.toBe('E-901')
    })
  })

  it('rambu batas speed baru dipakai roadLimit setelah dimuat ulang', async () => {
    await withRollback(async (sql) => {
      const ctx = await loadContext(sql)
      await sql`INSERT INTO road_point (id, kind, segment_id, offset_m, direction, sign_type, speed_limit_kmh, geom)
        SELECT 'RS-T9', 'sign', 'E02', length_m * 0.5, 'forward', 'speed_limit', 12, ST_LineInterpolatePoint(geom, 0.5)
        FROM road_segment WHERE id = 'E02'`
      const [p] = await sql<{ lon: number; lat: number; lon2: number; lat2: number }[]>`
        SELECT ST_X(ST_LineInterpolatePoint(geom, 0.7)) AS lon, ST_Y(ST_LineInterpolatePoint(geom, 0.7)) AS lat,
               ST_X(ST_LineInterpolatePoint(geom, 0.71)) AS lon2, ST_Y(ST_LineInterpolatePoint(geom, 0.71)) AS lat2
        FROM road_segment WHERE id = 'E02'`
      if (!p) throw new Error('E02 tidak ada')
      const a = ctx.proj.toXY(p.lon, p.lat)
      const b = ctx.proj.toXY(p.lon2, p.lat2)
      const heading = headingDeg(a, b)
      expect(ctx.interpreter.roadLimit(a, heading)?.ref).toBe('E02')
      await reloadRoads(sql, ctx)
      expect(ctx.interpreter.roadLimit(a, heading)).toEqual({ kmh: 12, ref: 'RS-T9', segmentId: 'E02' })
    })
  })
})

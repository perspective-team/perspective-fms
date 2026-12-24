// Import DXF: pratinjau (UTM ke WGS84 lewat PostGIS, tempel ke jalan, tebak jenis) lalu simpan baris yang oke.
import { readFileSync } from 'node:fs'
import type { Db } from '@fms/db'
import { loadSpeedSigns } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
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
const dxf = await import('./dxf-import.service')
const { resetRoadGraph } = await import('../routes/road-graph')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const sample = readFileSync(new URL('../../../../../../data/site/sample-import.dxf', import.meta.url), 'utf8')

afterEach(() => {
  resetRoadGraph()
  vi.clearAllMocks()
})

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withFleetRollback(async (sql) => {
    tx.current = sql
    try {
      await sql`DELETE FROM road_point WHERE kind = 'sign' OR source = 'dxf'`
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

const okItems = (rows: Awaited<ReturnType<typeof dxf.previewDxf>>['rows']) =>
  rows
    .filter((r) => r.status === 'ok')
    .map((r) => ({
      kind: r.kind,
      block: r.block,
      ...(r.signType ? { signType: r.signType } : {}),
      ...(r.speedLimitKmh ? { speedLimitKmh: r.speedLimitKmh } : {}),
      ...(r.label ? { label: r.label } : {}),
      lon: r.lon,
      lat: r.lat,
    }))

describe.skipIf(skip)('import DXF', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('pratinjau contoh: 14 baris, 1 jauh, 1 belum dipetakan, sisanya oke dekat jalan', async () => {
    await open(async () => {
      const p = await dxf.previewDxf(sample, 32750)
      expect(p.rows).toHaveLength(14)
      expect(p.outside).toBe(false)
      expect(p.skipped).toBe(1)
      const ok = p.rows.filter((r) => r.status === 'ok')
      expect(ok.filter((r) => r.kind === 'sign')).toHaveLength(10)
      expect(ok.filter((r) => r.kind === 'sta')).toHaveLength(2)
      for (const r of ok) expect(r.distM ?? 99).toBeLessThan(10)
      const speeds = p.rows.filter((r) => r.signType === 'speed_limit').map((r) => r.speedLimitKmh)
      expect(speeds.sort()).toEqual([20, 30])
      expect(p.rows.find((r) => r.block === 'LOGO_KONTRAKTOR')?.status).toBe('unmapped')
      const far = p.rows.filter((r) => r.status === 'far')
      expect(far).toHaveLength(1)
      expect(far[0]?.distM ?? 0).toBeGreaterThan(30)
      expect(p.blocks.find((b) => b.block === 'LOGO_KONTRAKTOR')).toMatchObject({ signType: null, count: 1 })
    })
  })

  it('EPSG salah: semua baris di luar site', async () => {
    await open(async () => {
      const p = await dxf.previewDxf(sample, 32650)
      expect(p.outside).toBe(true)
      expect(p.rows.some((r) => r.status === 'ok')).toBe(false)
    })
  })

  it('simpan baris oke: 10 rambu + 2 STA satu batch, batas speed dimuat, diumumkan sekali', async () => {
    await open(async (sql) => {
      const p = await dxf.previewDxf(sample, 32750)
      const r = await dxf.importDxf({ items: okItems(p.rows) }, 'dispatcher')
      expect(r.batch).toMatch(/^DXF-\d{14}$/)
      expect(r.ids).toHaveLength(12)
      const rows = await sql<{ kind: string; batch: string }[]>`
        SELECT kind, props->>'batch' AS batch FROM road_point WHERE source = 'dxf'`
      expect(rows.filter((x) => x.kind === 'sign')).toHaveLength(10)
      expect(rows.filter((x) => x.kind === 'sta')).toHaveLength(2)
      expect(new Set(rows.map((x) => x.batch))).toEqual(new Set([r.batch]))
      expect((await loadSpeedSigns(sql)).map((s) => s.kmh).sort()).toEqual([20, 30])
      expect(ops.publishOps).toHaveBeenCalledTimes(1)
    })
  })

  it('import ulang file yang sama: tidak ada titik kembar, ID lama dipakai (#35)', async () => {
    await open(async (sql) => {
      const items = okItems((await dxf.previewDxf(sample, 32750)).rows)
      const first = await dxf.importDxf({ items }, 'dispatcher')
      const again = await dxf.importDxf({ items }, 'dispatcher')
      expect(again.ids).toEqual(first.ids)
      const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM road_point WHERE source = 'dxf'`
      expect(n?.n).toBe(12)
    })
  })

  it('ingat pemetaan blok: LOGO_KONTRAKTOR yang pernah diimport sebagai area kerja alat', async () => {
    await open(async () => {
      const p = await dxf.previewDxf(sample, 32750)
      const logo = p.rows.find((r) => r.block === 'LOGO_KONTRAKTOR')
      if (!logo) throw new Error('logo tidak ada')
      await dxf.importDxf(
        {
          items: [
            { kind: 'sign', block: logo.block, signType: 'equipment_area', lon: logo.lon, lat: logo.lat },
          ],
        },
        'dispatcher',
      )
      const again = await dxf.previewDxf(sample, 32750)
      expect(again.rows.find((r) => r.block === 'LOGO_KONTRAKTOR')).toMatchObject({
        signType: 'equipment_area',
        status: 'ok',
      })
    })
  })

  it('satu baris 200 m dari jalan: semua ditolak DXF_ROW_INVALID, tidak ada yang tersimpan', async () => {
    await open(async (sql) => {
      const p = await dxf.previewDxf(sample, 32750)
      const items = okItems(p.rows)
      const bad = {
        kind: 'sign' as const,
        block: 'RAMBU_STOP',
        signType: 'stop' as const,
        lon: 116.8564,
        lat: -0.6358,
      }
      const e = await fail(dxf.importDxf({ items: [...items, bad] }, 'dispatcher'))
      expect(e).toMatchObject({ status: 400, code: 'DXF_ROW_INVALID' })
      expect(e.message).toContain(`Baris ${items.length + 1}`)
      const rows = await sql`SELECT 1 FROM road_point WHERE source = 'dxf'`
      expect(rows.length).toBe(0)
    })
  })
})

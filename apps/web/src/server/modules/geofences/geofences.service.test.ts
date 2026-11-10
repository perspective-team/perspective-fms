// Geofence dengan kode material yang tidak ada ditolak 400 (bukan 500 dari FK).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
const redisMock = { status: 'ready', hget: vi.fn(async () => '2020-03-02T02:00:00.000Z') }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  publishUi: vi.fn(async () => {}),
  sendSim: vi.fn(async () => {}),
}))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./geofences.service')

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
  return withRollback(async (sql) => {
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
            geometry: SQUARE as never,
            shape: { kind: 'polygon' },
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

  it('area muat/buang fleet aktif: ganti tipe, excavator, atau nonaktifkan 409, geometri boleh', async () => {
    await open(async (sql) => {
      const [f] = await sql<{ load: string; dump: string; name: string }[]>`
        SELECT load_geofence_id AS load, dump_geofence_id AS dump, name FROM fleet
        WHERE is_active AND load_geofence_id IS NOT NULL AND dump_geofence_id IS NOT NULL ORDER BY id LIMIT 1`
      if (!f) throw new Error('seed tanpa fleet aktif ber-area')
      for (const patch of [{ type: 'dumping' as const }, { loaderUnitId: 'EX-05' }, { isActive: false }]) {
        const e = await fail(service.update(f.load, patch, 'admin'))
        expect(e).toMatchObject({ status: 409, code: 'GEOFENCE_IN_FLEET' })
        expect(e.message).toContain(f.name)
      }
      expect(await fail(service.update(f.dump, { isActive: false }, 'admin'))).toMatchObject({
        code: 'GEOFENCE_IN_FLEET',
      })
      // nama dan batas speed tetap boleh
      await expect(service.update(f.load, { name: 'Area muat uji' }, 'admin')).resolves.toEqual({
        id: f.load,
      })
    })
  })
})

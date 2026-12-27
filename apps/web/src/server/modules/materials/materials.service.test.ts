// Tes API material: daftar, tambah, ubah, nonaktifkan, hapus, kunci pemakaian. Redis dan publish di-mock;
// DB lokal lewat withFleetRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))

const redisMock = { status: 'ready', hget: vi.fn(async () => '2026-11-07T02:00:00.000Z') }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const events: Record<string, unknown>[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    events.push(ev)
  }),
  publishUi: vi.fn(async (ev: Record<string, unknown>) => {
    events.push(ev)
  }),
  sendSim: vi.fn(async () => {}),
}))

// pemakaian nol palsu: mensimulasikan ritase yang masuk di sela cek pemakaian dan DELETE (FK 23503)
let fakeZeroUsage = false
vi.mock('./materials.repository', async (orig) => {
  const real = await orig<typeof import('./materials.repository')>()
  return {
    ...real,
    usageOf: vi.fn(async (...args: Parameters<typeof real.usageOf>) =>
      fakeZeroUsage
        ? { fleets: 0, activeFleetIds: [], geofences: 0, cycles: 0, cycles30d: 0, targets: 0 }
        : real.usageOf(...args),
    ),
  }
})

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./materials.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const ACTOR = 'admin'
const LIMESTONE = {
  code: 'LIMESTONE',
  name: 'Batu gamping',
  kind: 'product' as const,
  unit: 'TON' as const,
  densityTPerBcm: null,
  color: 'chart-3' as const,
  sort: 3,
  isActive: true,
  payloads: [{ modelId: 'HD785-7', payload: 35.5 }],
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

type Failure = { status: number; code: string; message: string }
async function fail(p: Promise<unknown>): Promise<Failure> {
  try {
    await p
  } catch (e) {
    return e as Failure
  }
  throw new Error('harusnya gagal')
}

/**
 * Baris audit yang ditulis di transaksi tes ini saja (e2e bisa meninggalkan audit LIMESTONE lama):
 * `ts` default `now()`, dan `now()` tetap sama selama satu transaksi.
 */
async function auditCount(sql: Db, action: string, code: string): Promise<number> {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM audit_log
    WHERE entity = 'material' AND entity_id = ${code} AND action = ${action}
      AND ts = now()`
  return r?.n ?? 0
}

beforeEach(() => {
  events.length = 0
  fakeZeroUsage = false
})
afterEach(() => {
  fakeZeroUsage = false
})

describe.skipIf(skip)('materials service', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('list: material urut, payload, pemakaian, model dump truck', async () => {
    await open(async () => {
      const r = await service.list()
      const ob = r.materials[0]
      expect(ob?.code).toBe('OB')
      expect(ob?.kind).toBe('waste')
      expect(ob?.payloads).toContainEqual({ modelId: 'HD785-7', payload: 40 })
      expect(ob?.usage.cycles).toBeGreaterThan(0)
      expect(ob?.usage.activeFleetIds).toContain('F1')
      expect(r.truckModels.map((m) => m.id)).toEqual(['FMX440-8x4', 'HD465-7R', 'HD785-7'])
    })
  })

  it('create: baris, payload, audit, event', async () => {
    await open(async (sql) => {
      await service.create(LIMESTONE, ACTOR)
      const [m] = await sql<{ kind: string; color: string; updatedBy: string }[]>`
        SELECT kind, color, updated_by FROM material WHERE code = 'LIMESTONE'`
      expect(m).toMatchObject({ kind: 'product', color: 'chart-3', updatedBy: ACTOR })
      const [p] = await sql<{ payload: number }[]>`
        SELECT payload::float8 AS payload FROM model_payload WHERE model_id = 'HD785-7' AND material_code = 'LIMESTONE'`
      expect(p?.payload).toBe(35.5)
      expect(await auditCount(sql, 'material_create', 'LIMESTONE')).toBe(1)
      expect(events).toContainEqual(expect.objectContaining({ type: 'materials_changed', code: 'LIMESTONE' }))
      expect(events).toContainEqual({ type: 'site_changed', data: { kind: 'materials', id: 'LIMESTONE' } })
    })
  })

  it('create: kode dobel 409, model tidak dikenal 400', async () => {
    await open(async () => {
      const dup = await fail(service.create({ ...LIMESTONE, code: 'OB' }, ACTOR))
      expect(dup).toMatchObject({ status: 409, code: 'MATERIAL_EXISTS' })
      const unknown = await fail(
        service.create({ ...LIMESTONE, payloads: [{ modelId: 'PC2000-8', payload: 30 }] }, ACTOR),
      )
      expect(unknown).toMatchObject({ status: 400, code: 'MATERIAL_MODEL_UNKNOWN' })
      expect(events).toEqual([])
    })
  })

  it('update: jenis/satuan OB terkunci karena ritase', async () => {
    await open(async (sql) => {
      const e = await fail(service.update('OB', { kind: 'product', unit: 'TON' }, ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'MATERIAL_LOCKED' })
      expect(e.message).toContain('ritase')
      const [m] = await sql<
        { kind: string; unit: string }[]
      >`SELECT kind, unit FROM material WHERE code = 'OB'`
      expect(m).toEqual({ kind: 'waste', unit: 'BCM' })
    })
  })

  it('update: jenis/satuan gabungan tidak cocok 400', async () => {
    await open(async () => {
      await service.create({ ...LIMESTONE, unit: 'WMT' }, ACTOR)
      const e = await fail(service.update('LIMESTONE', { kind: 'waste' }, ACTOR))
      expect(e).toMatchObject({ status: 400, code: 'MATERIAL_UNIT_KIND' })
    })
  })

  it('update: nama, warna, payload tersimpan + audit', async () => {
    await open(async (sql) => {
      await service.create(LIMESTONE, ACTOR)
      await service.update(
        'LIMESTONE',
        { name: 'Kapur', color: 'chart-4', payloads: [{ modelId: 'HD465-7R', payload: 20 }] },
        ACTOR,
      )
      const [m] = await sql<
        { name: string; color: string }[]
      >`SELECT name, color FROM material WHERE code = 'LIMESTONE'`
      expect(m).toEqual({ name: 'Kapur', color: 'chart-4' })
      const rows = await sql<{ modelId: string }[]>`
        SELECT model_id FROM model_payload WHERE material_code = 'LIMESTONE' ORDER BY model_id`
      expect(rows.map((r) => r.modelId)).toEqual(['HD465-7R'])
      expect(await auditCount(sql, 'material_update', 'LIMESTONE')).toBe(1)
    })
  })

  it('update: nonaktifkan material yang dipakai fleet aktif ditolak', async () => {
    await open(async () => {
      const e = await fail(service.update('OB', { isActive: false }, ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'MATERIAL_IN_ACTIVE_FLEET' })
      expect(e.message).toContain('F1')
      await service.create(LIMESTONE, ACTOR)
      await service.update('LIMESTONE', { isActive: false }, ACTOR)
    })
  })

  it('update: payload terakhir sebuah model tidak boleh dikosongkan', async () => {
    await open(async (sql) => {
      const e = await fail(service.update('OB', { payloads: [{ modelId: 'HD465-7R', payload: 24 }] }, ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'PAYLOAD_LAST' })
      expect(e.message).toContain('HD785-7')
      const rows = await sql`SELECT 1 FROM model_payload WHERE model_id = 'HD785-7' AND material_code = 'OB'`
      expect(rows.length).toBe(1)
    })
  })

  it('remove: material belum dipakai terhapus + audit', async () => {
    await open(async (sql) => {
      await service.create({ ...LIMESTONE, payloads: [{ modelId: 'HD785-7', payload: 30 }] }, ACTOR)
      events.length = 0
      await service.remove('LIMESTONE', ACTOR)
      expect((await sql`SELECT 1 FROM material WHERE code = 'LIMESTONE'`).length).toBe(0)
      expect((await sql`SELECT 1 FROM model_payload WHERE material_code = 'LIMESTONE'`).length).toBe(0)
      expect(await auditCount(sql, 'material_delete', 'LIMESTONE')).toBe(1)
      expect(events).toContainEqual(expect.objectContaining({ type: 'materials_changed', code: 'LIMESTONE' }))
    })
  })

  it('remove: material terpakai ditolak dengan rincian', async () => {
    await open(async () => {
      const e = await fail(service.remove('OB', ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'MATERIAL_IN_USE' })
      expect(e.message).toMatch(/fleet.*geofence.*ritase/)
    })
  })

  it('remove: FK dari ritase di sela cek jadi 409, bukan 500', async () => {
    await open(async () => {
      fakeZeroUsage = true
      const e = await fail(service.remove('OB', ACTOR))
      expect(e).toMatchObject({ status: 409, code: 'MATERIAL_IN_USE' })
    })
  })

  it('remove/update: kode tidak ada 404', async () => {
    await open(async () => {
      expect(await fail(service.remove('NOPE', ACTOR))).toMatchObject({ status: 404 })
      expect(await fail(service.update('NOPE', { name: 'Apa saja' }, ACTOR))).toMatchObject({ status: 404 })
    })
  })
})

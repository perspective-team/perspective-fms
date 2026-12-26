// Target per material di Pengaturan: semua material punya baris, kode tidak dikenal ditolak, material baru
// dapat target shift berjalan. DB lokal lewat withRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
// Senin 2 Mar 2020 10.00 WITA: Shift Siang berjalan, jauh dari data seed
const redisMock = { status: 'ready', hget: vi.fn(async () => '2020-03-02T02:00:00.000Z') }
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

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./settings.service')
const repo = await import('./settings.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const DAY = '2020-03-02'

type Failure = { status: number; code: string; message: string }
async function fail(p: Promise<unknown>): Promise<Failure> {
  try {
    await p
  } catch (e) {
    return e as Failure
  }
  throw new Error('harusnya gagal')
}

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    bindTx(sql)
    try {
      await sql`DELETE FROM site_setting`
      await sql`INSERT INTO material (code, name, unit, kind, sort, color) VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3')`
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

async function kapurRows(sql: Db) {
  return sql<{ target: number }[]>`
    SELECT target FROM shift_target WHERE material_code = 'KAPUR' AND shift_date = ${DAY} AND shift_code = 'DS'`
}

beforeEach(() => {
  events.length = 0
})

describe.skipIf(skip)('settings service target per material', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('get: semua material punya target default', async () => {
    await open(async () => {
      const r = await service.get()
      expect(r.defaults.targets.KAPUR).toBe(0)
      expect(r.defaults.targets.OB).toBe(12500)
      expect(r.effective.targets.KAPUR).toBe(0)
    })
  })

  it('get: "terakhir diubah" cuma dari aturan dan target, bukan setelan lain di tabel yang sama', async () => {
    await open(async (sql) => {
      await sql`INSERT INTO site_setting (key, value, updated_by, updated_at) VALUES
        ('rules', '{}', 'admin', '2020-03-01'), ('fleet_limit', '{"maxTrucks": 80}', 'dispatcher', '2020-03-02')`
      expect(await repo.lastUpdate()).toEqual({ updatedAt: new Date('2020-03-01'), updatedBy: 'admin' })
    })
  })

  it('save: kode material tidak dikenal ditolak 400', async () => {
    await open(async () => {
      const e = await fail(service.save({ rules: {}, targets: { GONE: 10 } }, 'admin'))
      expect(e).toMatchObject({ status: 400, code: 'MATERIAL_UNKNOWN' })
      expect(e.message).toContain('GONE')
    })
  })

  it('save: target material baru membuat baris shift berjalan, 0 mengosongkan override', async () => {
    await open(async (sql) => {
      await service.save({ rules: {}, targets: { KAPUR: 1000 } }, 'admin')
      expect((await kapurRows(sql)).map((r) => r.target)).toEqual([1000])
      expect((await service.get()).overrides.targets.KAPUR).toBe(1000)

      await service.save({ rules: {}, targets: { KAPUR: 0 } }, 'admin')
      expect((await kapurRows(sql)).map((r) => r.target)).toEqual([0])
      expect((await service.get()).overrides.targets.KAPUR).toBeUndefined()
    })
  })

  it('save: cuma ubah aturan, target sama dengan efektif, tidak membuat baris material baru', async () => {
    await open(async (sql) => {
      const cur = await service.get()
      await service.save(
        { rules: { overspeed: { tolerance_kmh: 7 } }, targets: cur.effective.targets },
        'admin',
      )
      const [n] = await sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM shift_target WHERE material_code = 'KAPUR'`
      expect(n?.n).toBe(0)
    })
  })
})

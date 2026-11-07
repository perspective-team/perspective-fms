// Ringkasan + BBM per material dari data material (bukan kode OB/COAL ditulis mati).
// DB lokal lewat withRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { INITIAL_SCHEDULE, productionDayIn } from '@fms/domain'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
const redisMock = { status: 'ready', hget: vi.fn(async () => null) }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./reports.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'

function periodOf(day: string) {
  const d = productionDayIn(INITIAL_SCHEDULE, day)
  return { preset: 'custom' as const, from: d.start, to: d.end, label: day }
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

async function insertCycle(sql: Db, unit: string, material: string, payload: number, minute: number) {
  const at = new Date(Date.parse(`${DAY}T01:00:00Z`) + minute * 60_000)
  await sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
    VALUES (${unit}, 'EX-01', ${material}, ${DAY}, 'DS', ${at}, ${at}, ${payload}, 'valid')`
}

describe.skipIf(skip)('reports service per material', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('overview per material', async () => {
    const r = await open(async (sql) => {
      await sql`
        INSERT INTO material (code, name, unit, kind, sort, color, is_active)
        VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3', false)`
      await insertCycle(sql, 'DT-101', 'OB', 100, 0)
      await insertCycle(sql, 'DT-102', 'OB', 100, 1)
      await insertCycle(sql, 'DT-301', 'COAL', 30, 2)
      await insertCycle(sql, 'DT-302', 'COAL', 30, 3)
      await insertCycle(sql, 'DT-303', 'KAPUR', 20, 4)
      await sql`
        INSERT INTO shift_target (shift_date, shift_code, material_code, target)
        VALUES (${DAY}, 'DS', 'OB', 12500), (${DAY}, 'DS', 'COAL', 2000)`
      return service.overview(periodOf(DAY))
    })
    expect(r.production.map((p) => p.materialCode)).toEqual(['OB', 'COAL', 'KAPUR'])
    expect(r.production[2]).toMatchObject({
      name: 'Kapur',
      kind: 'product',
      color: 'chart-3',
      actual: 20,
      target: 0,
      targetPerHour: null,
    })
    expect(r.production[0]).toMatchObject({
      name: 'Overburden',
      unit: 'BCM',
      kind: 'waste',
      actual: 200,
      ritase: 2,
    })
    expect(r.stripRatio).toBe(200 / 80)
    expect(Object.keys(r.fuelRatio)).toEqual(['OB', 'COAL', 'KAPUR'])
    expect(r.production[0]?.targetPerHour).toBe(12500 / 12)
  })

  it('fuel: nama dan satuan material per fleet', async () => {
    const r = await open(async (sql) => {
      const [d] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      return service.fuel(periodOf(d?.d ?? DAY))
    })
    expect(r.fleets.length).toBeGreaterThan(0)
    for (const f of r.fleets) {
      expect(f.materialName).not.toBe('')
      expect(['BCM', 'TON']).toContain(f.materialUnit)
    }
  })
})

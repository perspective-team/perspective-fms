// Tes ringkasan shift per unit, HM terakhir, dan jam login. DB lokal lewat withRollback, data tahun 2020.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { getUnitShiftStats, unitsShiftSummary } = await import('./units.service')
const { unitActive } = await import('./units.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const NOW = new Date('2020-03-01T05:00:00.000Z')
const RANGE = { from: new Date('2020-03-01T00:00:00Z'), to: new Date('2020-03-02T00:00:00Z') }
const at = (iso: string) => new Date(iso)

async function seed(sql: Db) {
  const cycle = (payload: number, dumpEnd: string, status: string) => sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
    SELECT 'DT-101', 'EX-01', code, '2020-03-01', 'DS', ${at(dumpEnd)}, ${at(dumpEnd)}, ${payload}, ${status}
    FROM material WHERE unit = 'BCM' LIMIT 1`
  await cycle(20, '2020-03-01T01:00:00Z', 'valid')
  await cycle(30, '2020-03-01T02:00:00Z', 'valid')
  await cycle(99, '2020-03-01T03:00:00Z', 'suspect')
  await sql`INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l) VALUES ('DT-101', ${at('2020-03-01T01:00:00Z')}, 40), ('DT-101', ${at('2020-03-01T02:00:00Z')}, 50)`
}

describe.skipIf(skip)('ringkasan unit (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('ringkasan shift: truk, excavator, fuel', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      const rows = await unitsShiftSummary(RANGE, { production: true, fuel: true })
      const dt = rows.find((r) => r.unitId === 'DT-101')
      expect(dt).toMatchObject({ volume: 50, materialUnit: 'BCM', fuelUsedL: 90 })
      expect(typeof dt?.hmLast).toBe('number')
      expect(rows.find((r) => r.unitId === 'EX-01')?.volume).toBe(50)
      const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM unit WHERE is_active`
      expect(rows).toHaveLength(n?.n ?? -1)
    })
  })

  it('tanpa akses produksi dan fuel', async () => {
    await withRollback(async (sql) => {
      current = sql
      await seed(sql)
      const rows = await unitsShiftSummary(RANGE, { production: false, fuel: false })
      expect(rows.find((r) => r.unitId === 'DT-101')).toMatchObject({
        volume: null,
        materialUnit: null,
        fuelUsedL: null,
      })
    })
  })

  it('unit aktif: nonaktif dan tidak ada = false', async () => {
    await withRollback(async (sql) => {
      current = sql
      expect(await unitActive('DT-101')).toBe(true)
      expect(await unitActive('DT-999')).toBe(false)
      await sql`UPDATE unit SET is_active = false WHERE id = 'DT-101'`
      expect(await unitActive('DT-101')).toBe(false)
    })
  })

  it('statistik unit punya HM dan jam login', async () => {
    await withRollback(async (sql) => {
      current = sql
      const s = await getUnitShiftStats('DT-101', NOW)
      expect(typeof s.hmLast).toBe('number')
      expect(s.loginAt === null || typeof s.loginAt === 'string').toBe(true)
      await expect(getUnitShiftStats('DT-999', NOW)).rejects.toMatchObject({ status: 404 })
    })
  })
})

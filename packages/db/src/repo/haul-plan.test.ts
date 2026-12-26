import type { HaulPlan } from '@fms/shared'
import { beforeAll, describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { fillHaulData, haulPlans, upsertHaulPlans } from './haul-plan'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const plan = (month: string, productionTon: number): HaulPlan => ({
  group: 'internal',
  month,
  productionTon,
  reportedTon: null,
  distanceM: 28_000,
  fuelL: 1000,
  fuelRatio: 0.070486,
  ewhH: 100,
  paUnits: 82,
  uaUnits: 82,
  rainH: null,
  fogH: null,
  slipperyH: null,
})

describe.skipIf(skip)('haul_plan', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('import menimpa bulan yang sama; nilai kembali persis', async () => {
    await withRollback(async (sql) => {
      const [u] = await sql<{ id: string }[]>`SELECT id FROM app_user LIMIT 1`
      const by = { actor: u?.id as string, at: new Date('2026-12-25T00:00:00Z') }
      await upsertHaulPlans(sql, [plan('2020-01', 10), { ...plan('2020-02', 20), reportedTon: 19 }], by)
      await upsertHaulPlans(sql, [plan('2020-02', 25)], by)
      const rows = (await haulPlans(sql)).filter((p) => p.month.startsWith('2020'))
      expect(rows.map((r) => [r.month, r.productionTon, r.reportedTon])).toEqual([
        ['2020-01', 10, null],
        // aktual kosong di import kedua: aktual lama tetap
        ['2020-02', 25, 19],
      ])
      expect(rows[0]).toMatchObject(plan('2020-01', 10))
    })
  })

  it('isi data lama: cuma yang kosong, isian admin dan plan yang sudah ada tetap', async () => {
    await withRollback(async (sql) => {
      await sql`UPDATE unit SET haul_group = 'external' WHERE id = 'DT-101'`
      const d = {
        units: [
          { id: 'DT-101', haul_group: 'internal' as const },
          { id: 'DT-102', haul_group: 'internal' as const },
          { id: 'DT-103' },
        ],
        fleets: [{ id: 'F1', haul_group: 'internal' as const }],
        plans: [plan('2020-01', 10)],
      }
      expect(await fillHaulData(sql, d)).toEqual({ units: 1, fleets: 1, plans: 1 })
      expect(await fillHaulData(sql, d)).toEqual({ units: 0, fleets: 0, plans: 0 })
      const [u] = await sql<{ haulGroup: string }[]>`SELECT haul_group FROM unit WHERE id = 'DT-101'`
      expect(u?.haulGroup).toBe('external')
    })
  })
})

// Tes integrasi (DB lokal yang sudah dimigrasi dan di-seed). Semua tulisan (target shift) di dalam
// withFleetRollback, jadi DB tidak berubah. Di CI tanpa skema, tes dilewati kalau `CI` di-set.
// FMS_SNAPSHOT_DIR=<folder> menyimpan hasil KPI ke <folder>/kpi.json untuk dibandingkan sebelum vs sesudah refactor.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { shiftByDate } from '@fms/domain'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadContext } from './context'
import { computeKpi } from './kpi'
import type { Processor } from './processor'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

describe.skipIf(skip)('computeKpi', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('computeKpi shift DS lampau dari histori seed', async () => {
    await withFleetRollback(async (sql) => {
      const [r] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      const day = new Date(Date.parse(`${r?.d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
      const shift = shiftByDate(day, 'DS')
      const ctx = await loadContext(sql)
      const units = new Map([...ctx.units.keys()].map((id) => [id, { id, status: 'operating' }]))
      const kpi = await computeKpi(sql, ctx, { units } as unknown as Processor, shift.end.getTime() - 60_000)
      expect(kpi.production.OB?.actual).toBeGreaterThan(0)
      expect(kpi.production.COAL?.actual).toBeGreaterThan(0)
      expect(kpi.fuelRatio.OB).not.toBeNull()
      expect(kpi.production.OB).toMatchObject({
        label: 'Overburden',
        unit: 'BCM',
        kind: 'waste',
        sort: 1,
        color: 'chart-1',
        active: true,
      })
      expect(kpi.production.COAL).toMatchObject({
        label: 'Batubara',
        unit: 'ton',
        kind: 'product',
        sort: 2,
        color: 'chart-2',
      })
      const dir = process.env.FMS_SNAPSHOT_DIR
      if (dir) writeFileSync(join(dir, 'kpi.json'), JSON.stringify(kpi, null, 2))
    })
  })

  it('truk breakdown tetap tercantum di fleet tapi tidak dihitung di MF (outTrucks)', async () => {
    await withFleetRollback(async (sql) => {
      const [r] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      const day = new Date(Date.parse(`${r?.d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
      const at = shiftByDate(day, 'DS').end.getTime() - 60_000
      const ctx = await loadContext(sql)
      const proc = (broken: string | null) =>
        ({
          units: new Map(
            [...ctx.units.keys()].map((id) => [
              id,
              { id, status: id === broken ? 'breakdown' : 'operating' },
            ]),
          ),
        }) as unknown as Processor
      const fleetOf = ctx.units.get('DT-204')?.fleetId
      if (!fleetOf) throw new Error('DT-204 tanpa fleet di DB, jalankan demo reset dulu')
      const all = (await computeKpi(sql, ctx, proc(null), at)).fleets.find((f) => f.id === fleetOf)
      const bd = (await computeKpi(sql, ctx, proc('DT-204'), at)).fleets.find((f) => f.id === fleetOf)
      expect(all?.outTrucks).toEqual([])
      expect(bd?.trucks).toContain('DT-204')
      expect(bd?.outTrucks).toEqual(['DT-204'])
      const n = all?.trucks.length ?? 0
      expect(bd?.mf).toBeCloseTo(((all?.mf ?? 0) * (n - 1)) / n, 1)
      // alat muat breakdown: fleet tidak memuat, MF 0. Sejak fleet dikunci front (10 Des) data seed tidak punya
      // excavator, jadi bagian ini cuma dicek kalau fleet masih punya alat muat
      const loader = all?.loaderId
      if (loader) {
        const ex = (await computeKpi(sql, ctx, proc(loader), at)).fleets.find((f) => f.id === fleetOf)
        expect(ex?.mf).toBe(0)
      }
    })
  })

  it('loader yang juga dipakai fleet nonaktif: BBM-nya tidak dihitung dua kali', async () => {
    await withFleetRollback(async (sql) => {
      const [r] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      const day = new Date(Date.parse(`${r?.d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
      const at = shiftByDate(day, 'DS').end.getTime() - 60_000
      const ctx = await loadContext(sql)
      const proc = { units: new Map() } as unknown as Processor
      const [f] = await sql<
        { loadGeofenceId: string; materialCode: string }[]
      >`SELECT load_geofence_id, material_code FROM fleet WHERE is_active ORDER BY id LIMIT 1`
      const other = [...ctx.materials.keys()].find((c) => c !== f?.materialCode)
      const before = await computeKpi(sql, ctx, proc, at)
      await sql`INSERT INTO fleet (id, name, load_geofence_id, material_code, is_active)
                VALUES ('F-UJI', 'Uji', ${f?.loadGeofenceId ?? ''}, ${other ?? ''}, false)`
      const after = await computeKpi(sql, ctx, proc, at)
      expect(before.fuelUsedL).toBeGreaterThan(0)
      expect(after.fuelUsedL).toBe(before.fuelUsedL)
    })
  })
})

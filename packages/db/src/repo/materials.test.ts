// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withRollback.
import { loadSiteConfig } from '@fms/shared/config'
import { masterFiles } from '@fms/shared/master'
import { beforeAll, describe, expect, it } from 'vitest'
import { materialRowsFromProfile, payloadRowsFromModels } from '../seed/material-rows'
import { dbReady, withRollback } from '../test-db'
import { loadMaterials, loadModelPayloads, materialUsage } from './materials'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const SINCE = new Date('2000-01-01T00:00:00Z')

describe.skipIf(skip)('repo material', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('migration sama dengan seed', async () => {
    await withRollback(async (sql) => {
      const profile = masterFiles.commodityProfiles()[loadSiteConfig().commodity_profile]
      if (!profile) throw new Error('profil hilang')
      const seed = materialRowsFromProfile(profile)
      const pick = (r: { code: string; kind: string; sort: number; color: string; unit: string }) => ({
        code: r.code,
        kind: r.kind,
        sort: r.sort,
        color: r.color,
        unit: r.unit,
      })
      // material tambahan dari e2e (dibuat lewat UI, nonaktif) tidak dihitung, cuma isi seed yang dibandingkan
      const seedCodes = new Set(seed.map((m) => m.code))
      const loaded = (await loadMaterials(sql)).filter((m) => seedCodes.has(m.code))
      expect(loaded.map(pick)).toEqual(seed.map(pick))

      const bySort = new Map(seed.map((m) => [m.code, m.sort]))
      const expected = payloadRowsFromModels(
        masterFiles.equipmentModels(),
        seed.map((m) => m.code),
      ).sort(
        (a, b) =>
          a.modelId.localeCompare(b.modelId) ||
          (bySort.get(a.materialCode) ?? 0) - (bySort.get(b.materialCode) ?? 0) ||
          a.materialCode.localeCompare(b.materialCode),
      )
      expect((await loadModelPayloads(sql)).filter((p) => seedCodes.has(p.materialCode))).toEqual(expected)
    })
  })

  it('CHECK satuan menolak waste bersatuan WMT', async () => {
    await withRollback(async (sql) => {
      const err = await sql`
        INSERT INTO material (code, name, unit, kind) VALUES ('KAPUR', 'Kapur', 'WMT', 'waste')`.catch(
        (e: { code?: string }) => e,
      )
      expect((err as { code?: string }).code).toBe('23514')
    })
  })

  it('materialUsage menghitung fleet, geofence, ritase, target', async () => {
    await withRollback(async (sql) => {
      await sql`INSERT INTO material (code, name, unit, kind, sort, color) VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3')`
      let usage = await materialUsage(sql, SINCE)
      const ob = usage.get('OB')
      expect(ob?.fleets).toBeGreaterThanOrEqual(1)
      expect(ob?.geofences).toBeGreaterThanOrEqual(1)
      expect(ob?.cycles).toBeGreaterThan(0)
      expect(ob?.cycles30d).toBeGreaterThan(0)
      expect(ob?.targets).toBeGreaterThan(0)
      expect(ob?.activeFleetIds).toContain('F1')
      expect(usage.get('KAPUR')).toEqual({
        fleets: 0,
        activeFleetIds: [],
        geofences: 0,
        cycles: 0,
        cycles30d: 0,
        targets: 0,
      })

      await sql`
        INSERT INTO site_setting (key, value) VALUES ('targets', ${sql.json({ KAPUR: 100 })})
        ON CONFLICT (key) DO UPDATE SET value = site_setting.value || jsonb_build_object('KAPUR', 100)`
      usage = await materialUsage(sql, SINCE)
      expect(usage.get('KAPUR')?.targets).toBe(1)
    })
  })
})

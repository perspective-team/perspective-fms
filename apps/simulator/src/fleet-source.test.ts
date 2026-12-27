// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withFleetRollback.
import { applySiteProfile, insertFleet, loadFleetWorld, nextFleetId, SiteRedisError } from '@fms/db'
import { dbReady, resetSeedFleetState, testDbUrl, withFleetRollback, withRollback } from '@fms/db/test-db'
import type { FleetCalibration } from '@fms/shared'
import { readJsonFile } from '@fms/shared/config'
import pino from 'pino'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SimEngine } from './engine'
import { createFleetSource, loadInitialFleetData, watchSite } from './fleet-source'
import { loadWorld } from './world'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const log = pino({ level: 'silent' })
const ownRedisDb = () =>
  withRollback(
    async (sql) => (await sql<{ redisDb: number }[]>`SELECT redis_db FROM site_self`)[0]?.redisDb ?? -1,
  )
const AT = new Date('2026-11-05T00:00:00Z')

describe.skipIf(skip)('sumber fleet simulator', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('fleet baru dari database dijalankan simulator', async () => {
    await withFleetRollback(async (sql) => {
      // fleet buatan e2e (nonaktif) boleh ada: kode fleet baru dihitung, bukan ditulis mati
      await resetSeedFleetState(sql)
      const id = await nextFleetId(sql)
      await sql`
        INSERT INTO route (id, name, kind, fleet_id, from_node, to_node, node_ids, edges, length_m, geom)
        SELECT replace(id, 'F5', ${id}), replace(name, 'F5', ${id}), kind, ${id}, from_node, to_node, node_ids,
               edges, length_m, geom
        FROM route WHERE id IN ('R-F5-HAUL', 'R-F5-RETURN')`
      const [f5] = await sql<
        { calibration: FleetCalibration }[]
      >`SELECT calibration FROM fleet WHERE id = 'F5'`
      await insertFleet(sql, {
        id,
        name: 'Fleet Uji',
        materialCode: 'COAL',
        loadGeofenceId: 'GF-LZ-05',
        dumpGeofenceId: 'GF-DZ-ROM',
        isActive: true,
        calibration: f5?.calibration as FleetCalibration,
        actor: null,
        at: AT,
      })
      await sql`UPDATE fleet_assignment SET ended_at = ${AT} WHERE unit_id = 'DT-305' AND ended_at IS NULL`
      await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, reason)
                VALUES ('DT-305', ${id}, ${AT}, 'uji')`

      const world = loadWorld(await loadFleetWorld(sql))
      const engine = new SimEngine(
        world,
        { telemetry: () => {}, ops: () => {} },
        { seed: 1, emitIntervalS: 2, randomEvents: false, randomWeather: false },
        AT.getTime(),
      )
      const f6 = engine.fleets.get(id)
      expect(f6?.dumpNode).toBe('ROM')
      expect(f6?.haul.toNode).toBe('ROM')
      expect(engine.fleets.get('F5')?.active).toBe(false)
      const dt = engine.units.get('DT-305')
      expect(dt?.behavior).toBe('truck')
      expect(dt?.fleetId).toBe(id)
    })
  })

  it('sumber database ikut membawa jalan (graf simulator dari DB)', async () => {
    const src = createFleetSource({
      databaseUrl: testDbUrl(),
      site: { id: 'bka', redisDb: await ownRedisDb() },
      log,
    })
    try {
      expect(await src.verify()).toBe(true)
      const d = await src.load()
      expect(d?.roads?.edges.length ?? 0).toBeGreaterThanOrEqual(21)
      expect(d?.roads?.nodes.some((n) => n.id === 'ROM')).toBe(true)
      const world = loadWorld(d ?? undefined)
      for (const id of world.routes.keys()) expect(() => world.path(id), id).not.toThrow()
    } finally {
      await src.close()
    }
  })

  it('nomor Redis milik site lain: menolak, saat start maupun saat memuat ulang', async () => {
    const src = createFleetSource({ databaseUrl: testDbUrl(), site: { id: 'bka', redisDb: 0 }, log })
    try {
      await expect(src.verify()).rejects.toThrow(/make site-up SITE=bka/)
      await expect(src.load()).rejects.toThrow(/make site-up SITE=bka/)
    } finally {
      await src.close()
    }
  })
})

describe('database mati', () => {
  afterEach(() => applySiteProfile('bka'))

  it('database hidup lagi dan nomornya terbukti salah: dilaporkan sekali, lalu berhenti mengecek', async () => {
    const wrong = new SiteRedisError('salah')
    const verify = vi.fn().mockResolvedValueOnce(false).mockRejectedValue(wrong)
    const onMismatch = vi.fn()
    const stop = watchSite({ verified: false, verify }, onMismatch, 1)
    try {
      await vi.waitFor(() => expect(onMismatch).toHaveBeenCalledWith(wrong))
      await new Promise((r) => setTimeout(r, 30))
      expect(onMismatch).toHaveBeenCalledTimes(1)
      expect(verify.mock.calls).toEqual([[{ tries: 1 }], [{ tries: 1 }]])
    } finally {
      stop()
    }
  })

  it('simulator lanjut dengan file milik site-nya, bukan bka', async () => {
    applySiteProfile('mbma')
    const warn = vi.fn()
    const src = createFleetSource({
      databaseUrl: 'postgres://x@localhost:1/x',
      site: { id: 'mbma', redisDb: 2 },
      log: { ...log, error: vi.fn(), warn } as unknown as typeof log,
    })
    expect(await src.verify({ tries: 2, delayMs: 1 })).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    const d = await loadInitialFleetData(src, log, { tries: 1 })
    await src.close()
    const own = readJsonFile<{ fleets: { id: string; name: string }[] }>('data/profiles/mbma/fleets.json')
    expect(d.fleets.map((f) => [f.id, f.name])).toEqual(own.fleets.map((f) => [f.id, f.name]))
  })
})

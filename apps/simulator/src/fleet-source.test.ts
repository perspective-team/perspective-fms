// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withRollback.
import { insertFleet, loadFleetWorld, nextFleetId } from '@fms/db'
import { dbReady, resetSeedFleetState, withRollback } from '@fms/db/test-db'
import type { FleetCalibration } from '@fms/shared'
import pino from 'pino'
import { beforeAll, describe, expect, it } from 'vitest'
import { SimEngine } from './engine'
import { createFleetSource } from './fleet-source'
import { loadWorld } from './world'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const log = pino({ level: 'silent' })
const AT = new Date('2026-11-05T00:00:00Z')

describe.skipIf(skip)('sumber fleet simulator', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('fleet baru dari database dijalankan simulator', async () => {
    await withRollback(async (sql) => {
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
        loaderUnitId: 'EX-05',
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
      databaseUrl: process.env.DATABASE_URL ?? 'postgres://fms:fms_dev_pw@localhost:5433/fms',
      log,
    })
    try {
      const d = await src.load()
      expect(d?.roads?.edges.length ?? 0).toBeGreaterThanOrEqual(21)
      expect(d?.roads?.nodes.some((n) => n.id === 'ROM')).toBe(true)
      const world = loadWorld(d ?? undefined)
      for (const id of world.routes.keys()) expect(() => world.path(id), id).not.toThrow()
    } finally {
      await src.close()
    }
  })

  it('tanpa DATABASE_URL: sumber file', async () => {
    const src = createFleetSource({ databaseUrl: undefined, log })
    expect(src.kind).toBe('files')
    const d = await src.load()
    expect(d?.fleets).toHaveLength(5)
    await src.close()
  })
})

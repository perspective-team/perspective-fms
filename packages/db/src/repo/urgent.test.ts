// Tes integrasi: butuh DB lokal yang sudah dimigrasi + seed. Semua data uji di dalam withFleetRollback.
import { describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withFleetRollback } from '../test-db'
import { closeUrgentIfTargetMet, urgentProgress } from './urgent'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const SINCE = '2026-11-08T01:00:00Z'

async function makeUrgent(sql: Db, target: unknown) {
  await sql`UPDATE geofence SET is_active = true, material_code = COALESCE(material_code, 'OB'),
              props = props || ${sql.json({ urgent: true, urgentSince: SINCE, target } as never)}
            WHERE id = 'GF-DZ-T1'`
}

async function rit(sql: Db, at: string, payload: number, status = 'valid') {
  await sql`
    INSERT INTO cycle (unit_id, loader_unit_id, material_code, dump_geofence_id, shift_date, shift_code,
                       load_end_at, dump_end_at, payload, status)
    VALUES ('DT-101', NULL, 'OB', 'GF-DZ-T1', '2026-11-08', 'DS', ${new Date(at)}, ${new Date(at)}, ${payload}, ${status})`
}

describe.skipIf(skip)('request material: target', () => {
  it('capaian dihitung sejak urgentSince, cuma ritase valid', async () => {
    await withFleetRollback(async (sql) => {
      await sql`DELETE FROM cycle WHERE dump_geofence_id = 'GF-DZ-T1'`
      await makeUrgent(sql, { unit: 'rit', value: 3 })
      await rit(sql, '2026-11-08T00:30:00Z', 30) // sebelum dinyalakan
      await rit(sql, '2026-11-08T01:10:00Z', 30)
      await rit(sql, '2026-11-08T01:20:00Z', 30, 'suspect')
      expect((await urgentProgress(sql, ['GF-DZ-T1'])).get('GF-DZ-T1')).toEqual({ rit: 1, volume: 30 })
    })
  })

  it('target ritase tercapai: nonaktif, closedBy target, audit worker, tidak tertutup dua kali', async () => {
    await withFleetRollback(async (sql) => {
      await sql`DELETE FROM cycle WHERE dump_geofence_id = 'GF-DZ-T1'`
      await makeUrgent(sql, { unit: 'rit', value: 2 })
      await rit(sql, '2026-11-08T01:10:00Z', 30)
      expect(await closeUrgentIfTargetMet(sql, 'GF-DZ-T1', new Date('2026-11-08T01:11:00Z'))).toBeNull()
      await rit(sql, '2026-11-08T01:20:00Z', 30)
      const closed = await closeUrgentIfTargetMet(sql, 'GF-DZ-T1', new Date('2026-11-08T01:21:00Z'))
      expect(closed).toMatchObject({ id: 'GF-DZ-T1', progress: { rit: 2, volume: 60 } })
      const [g] = await sql<{ isActive: boolean; props: Record<string, unknown> }[]>`
        SELECT is_active, props FROM geofence WHERE id = 'GF-DZ-T1'`
      expect(g?.isActive).toBe(false)
      expect(g?.props.closedBy).toBe('target')
      const [a] = await sql<{ actor: string }[]>`
        SELECT actor FROM audit_log WHERE entity_id = 'GF-DZ-T1' ORDER BY id DESC LIMIT 1`
      expect(a?.actor).toBe('worker')
      expect(await closeUrgentIfTargetMet(sql, 'GF-DZ-T1', new Date('2026-11-08T01:22:00Z'))).toBeNull()
    })
  })

  it('tanpa target atau bukan request material: tidak pernah ditutup', async () => {
    await withFleetRollback(async (sql) => {
      await makeUrgent(sql, null)
      await rit(sql, '2026-11-08T01:10:00Z', 30)
      expect(await closeUrgentIfTargetMet(sql, 'GF-DZ-T1', new Date())).toBeNull()
      expect(await closeUrgentIfTargetMet(sql, 'GF-DZ-T2', new Date())).toBeNull()
    })
  })
})

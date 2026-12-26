// Tes Demo reset setelah dispatcher mengubah fleet: F1 sampai F5 kembali seperti seed, fleet buatan nonaktif.
// Redis dan ops/sim di-mock; semua query ke DB lokal di dalam withFleetRollback (butuh `make infra && make seed`).
import { type Db, nextFleetId } from '@fms/db'
import { asRootDb, dbReady, resetSeedFleetState, withFleetRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))

const NOW = '2026-11-05T02:00:00.000Z'
const live = liveSnapshotJson()
const redisMock = {
  status: 'ready',
  del: vi.fn(async (_k: string) => 1),
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (k: string) => (k === KEYS.liveSnapshot ? live : null)),
  hget: vi.fn(async (_k: string, field: string) => (field === 'speed' ? '1' : NOW)),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
let beforeSim: ((c: SimCommand) => Promise<void>) | null = null
const uiEvents: { type: string; data: Record<string, unknown> }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    await beforeSim?.(c)
    simSent.push(c)
  }),
  publishUi: vi.fn(async (ev: { type: string; data: Record<string, unknown> }) => {
    uiEvents.push(ev)
  }),
}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return asRootDb(current)
  },
}))

const demo = await import('./demo.service')
const fleetsSvc = await import('../fleets/fleets.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

beforeEach(() => {
  published.length = 0
  simSent.length = 0
  uiEvents.length = 0
  beforeSim = null
})

describe.skipIf(skip)('Demo reset dengan fleet buatan dispatcher', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('reset mengembalikan F1 sampai F5, fleet buatan nonaktif, skenario SCN-06 jalan lagi', async () => {
    await withFleetRollback(async (sql) => {
      current = sql
      await resetSeedFleetState(sql)
      const expected = await nextFleetId(sql)
      // dispatcher membuat fleet baru aktif di front EX-05, mengubah F2, dan memindah DT-305 ke fleet itu
      const { id } = await fleetsSvc.createFleet(
        {
          name: 'Fleet EX-02 baru',
          loadGeofenceId: 'GF-LZ-05',
          materialCode: 'COAL',
          dumpGeofenceId: 'GF-DZ-ROM',
          truckIds: [],
          isActive: true,
        },
        'dispatcher',
      )
      expect(id).toBe(expected)
      await sql`UPDATE fleet SET name = 'Fleet Barat', dump_geofence_id = 'GF-DZ-T2', calibration = '{}' WHERE id = 'F2'`
      // nama fleet bawaan dipakai fleet buatan setelah F2 berganti nama
      await sql`UPDATE fleet SET name = 'Fleet EX-02' WHERE id = ${id}`
      await sql`UPDATE fleet_assignment SET ended_at = ${NOW} WHERE unit_id = 'DT-305' AND ended_at IS NULL`
      await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, reason) VALUES ('DT-305', ${id}, ${NOW}, 'uji')`
      await sql`UPDATE geofence SET material_code = 'OB' WHERE id = 'GF-LZ-05'`

      await expect(demo.run('SCN-06', 'dispatcher')).rejects.toMatchObject({
        status: 409,
        message: 'EX-05 sudah aktif. Reset demo dulu untuk mengulang.',
      })

      published.length = 0
      simSent.length = 0
      uiEvents.length = 0
      await demo.reset('dispatcher')

      const want = masterFiles.fleets().find((f) => f.id === 'F2')
      const [f2] = await sql<
        { name: string; dumpGeofenceId: string; calibration: unknown; isActive: boolean }[]
      >`
        SELECT name, dump_geofence_id, calibration, is_active FROM fleet WHERE id = 'F2'`
      expect(f2).toEqual({
        name: want?.name,
        dumpGeofenceId: want?.dump_geofence,
        calibration: want?.calibration,
        isActive: true,
      })
      const [f6] = await sql<
        { name: string; isActive: boolean }[]
      >`SELECT name, is_active FROM fleet WHERE id = ${id}`
      expect(f6).toEqual({ name: `Fleet EX-02 (${id})`, isActive: false })
      const [asg] = await sql<{ fleetId: string | null }[]>`
        SELECT fleet_id FROM fleet_assignment WHERE unit_id = 'DT-305' AND ended_at IS NULL`
      expect(asg?.fleetId).toBeNull()
      const [gf] = await sql<
        { materialCode: string }[]
      >`SELECT material_code FROM geofence WHERE id = 'GF-LZ-05'`
      expect(gf?.materialCode).toBe('COAL')
      expect(published.some((e) => e.type === 'demo_reset')).toBe(true)
      expect(redisMock.del).toHaveBeenCalledWith(KEYS.tabletExpected('DT-305'))
      expect(simSent.some((c) => c.cmd === 'reset')).toBe(true)
      expect(uiEvents.some((e) => e.type === 'site_changed' && e.data.kind === 'fleets')).toBe(true)

      await demo.run('SCN-06', 'dispatcher')
      const orders = await sql<{ unitId: string; fleetId: string }[]>`
        SELECT unit_id, fleet_id FROM dispatch_order
        WHERE unit_id IN ('DT-305', 'DT-306') AND kind = 'assign_fleet' AND status = 'sent' ORDER BY unit_id`
      expect(orders).toEqual([
        { unitId: 'DT-305', fleetId: 'F5' },
        { unitId: 'DT-306', fleetId: 'F5' },
      ])
    })
  })

  it('perintah yang dibuat atau diterima selama reset berjalan ikut dibatalkan', async () => {
    await withFleetRollback(async (sql) => {
      current = sql
      await resetSeedFleetState(sql)
      // simulator membuang perintah yang datang sebelum `reset`, jadi tidak ada yang akan menerimanya
      beforeSim = async (c) => {
        if (c.cmd !== 'reset') return
        await sql`INSERT INTO dispatch_order (unit_id, kind, target, status, created_by, created_at)
                  VALUES ('DT-305', 'standby', '{}', 'sent', 'dispatcher', ${NOW}),
                         ('DT-306', 'go_to', '{}', 'in_progress', 'dispatcher', ${NOW})`
      }
      await demo.reset('dispatcher')
      const open = await sql`
        SELECT unit_id, status FROM dispatch_order WHERE status IN ('sent', 'acknowledged', 'in_progress')`
      expect([...open]).toEqual([])
    })
  })

  it('cuma perintah yang benar dibatalkan reset yang diumumkan, masing-masing sekali', async () => {
    await withFleetRollback(async (sql) => {
      current = sql
      await resetSeedFleetState(sql)
      await sql`UPDATE dispatch_order SET status = 'cancelled' WHERE status IN ('sent', 'acknowledged', 'in_progress')`
      const insert = async (unitId: string, status: string) => {
        const [o] = await sql<{ id: number }[]>`
          INSERT INTO dispatch_order (unit_id, kind, target, status, created_by, created_at)
          VALUES (${unitId}, 'go_to', '{}', ${status}, 'dispatcher', ${NOW}) RETURNING id`
        return { unitId, orderId: o?.id }
      }
      const before = await insert('DT-305', 'in_progress')
      await insert('DT-305', 'completed')
      let during: typeof before | null = null
      beforeSim = async (c) => {
        if (c.cmd === 'reset') during = await insert('DT-306', 'sent')
      }
      await demo.reset('dispatcher')
      const want = [before, during]
      expect(
        published
          .filter((e) => e.type === 'order_cancelled')
          .map(({ unitId, orderId }) => ({ unitId, orderId })),
      ).toEqual(want)
      expect(uiEvents.filter((e) => e.data.status === 'cancelled').map((e) => e.data.id)).toEqual(
        want.map((o) => o?.orderId),
      )
      // simulator: yang kedua sesudah `reset`, jadi perintah yang dibuat sesudah `reset` ikut dilupakan
      expect(
        simSent.flatMap<number | string>((c) =>
          c.cmd === 'cancel_order' ? [c.orderId] : c.cmd === 'reset' ? ['reset'] : [],
        ),
      ).toEqual([before.orderId, 'reset', (during as typeof before | null)?.orderId])
    })
  })
})

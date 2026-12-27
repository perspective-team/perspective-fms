// Tes Assign dari detail unit (Next to dump/load, Loading/Dumping langsung, Batalkan) ke DB lokal.
// Redis dan ops/sim di-mock; semua query di dalam withFleetRollback (butuh `make infra && make seed`).
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand, type UnitLive } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))

const NOW = '2030-03-02T02:00:00.000Z'
let live: Record<string, Partial<UnitLive>> = {}
vi.mock('@/server/redis', () => ({
  redis: () => ({
    get: async (k: string) => (k === KEYS.liveSnapshot ? liveSnapshotJson(live) : null),
    hget: async () => NOW,
  }),
}))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const uiSent: { type: string; data: Record<string, unknown> }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: async (ev: Record<string, unknown>) => {
    published.push(ev)
  },
  sendSim: async (c: SimCommand) => {
    simSent.push(c)
  },
  publishUi: async (ev: { type: string; data: Record<string, unknown> }) => {
    uiSent.push(ev)
  },
}))

const svc = await import('./dispatch.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const DT = 'DT-101'
const ACTOR = 'dispatcher'

beforeEach(() => {
  live = {}
  published.length = 0
  simSent.length = 0
  uiSent.length = 0
})

/** DT di F1 tanpa titik buang khusus, area GF-DZ-B1 aktif. Kembalikan titik buang F1. */
async function arrange(sql: Db): Promise<string> {
  bindTx(sql)
  await sql`UPDATE fleet SET is_active = true WHERE id IN ('F1', 'F2')`
  await sql`UPDATE geofence SET is_active = true WHERE id = 'GF-DZ-B1'`
  await sql`UPDATE fleet_assignment SET ended_at = ${new Date(NOW)} WHERE unit_id = ${DT} AND ended_at IS NULL`
  await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at) VALUES (${DT}, 'F1', ${new Date(NOW)})`
  const [f] = await sql<{ dumpGeofenceId: string }[]>`SELECT dump_geofence_id FROM fleet WHERE id = 'F1'`
  return f?.dumpGeofenceId ?? ''
}

async function status(sql: Db, id: number) {
  const [r] = await sql<{ status: string }[]>`SELECT status FROM dispatch_order WHERE id = ${id}`
  return r?.status
}

async function audits(sql: Db, id: number) {
  return sql<{ action: string; actor: string }[]>`
    SELECT action, actor FROM audit_log WHERE entity = 'dispatch_order' AND entity_id = ${String(id)} ORDER BY id`
}

const reject = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e as { status: number; code: string }
  }
  throw new Error('harusnya ditolak')
}

describe.skipIf(skip)('Assign dari detail unit (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('next_dump: target berisi area dan simpul, dicatat di audit, simulator dapat dumpNode', async () => {
    await withFleetRollback(async (sql) => {
      await arrange(sql)
      const o = await svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1' }, ACTOR)
      expect(o.target).toMatchObject({ dumpGeofenceId: 'GF-DZ-B1', dumpNode: 'DP_B1' })
      expect(await audits(sql, o.id)).toEqual([{ action: 'unit_assign', actor: ACTOR }])
      expect(simSent).toContainEqual(
        expect.objectContaining({ cmd: 'order', kind: 'next_dump', dumpNode: 'DP_B1' }),
      )
      const view = await svc.unitAssign(DT)
      expect(view.assignment?.pending).toMatchObject({ id: o.id, kind: 'next_dump' })
      expect(view.dumps.some((d) => d.id === 'GF-DZ-B1')).toBe(true)
    })
  })

  it('perintah baru membatalkan next_dump yang sudah diterima tapi belum berlaku', async () => {
    await withFleetRollback(async (sql) => {
      await arrange(sql)
      const a = await svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1' }, ACTOR)
      await sql`UPDATE dispatch_order SET status = 'in_progress' WHERE id = ${a.id}`
      const b = await svc.createOrder({ unitId: DT, kind: 'next_load', fleetId: 'F2' }, ACTOR)
      expect(await status(sql, a.id)).toBe('cancelled')
      expect(b.target).toMatchObject({ label: expect.any(String) })
      expect(uiSent).toContainEqual({
        type: 'order_updated',
        data: { id: a.id, unitId: DT, status: 'cancelled' },
      })
    })
  })

  it('validasi: titik buang/fleet yang sama, muatan, breakdown, area nonaktif', async () => {
    await withFleetRollback(async (sql) => {
      const fleetDump = await arrange(sql)
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: fleetDump }, ACTOR)))
          .status,
      ).toBe(409)
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'next_load', fleetId: 'F1' }, ACTOR))).status,
      ).toBe(409)
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'dump_now', dumpGeofenceId: 'GF-DZ-B1' }, ACTOR)))
          .code,
      ).toBe('UNIT_EMPTY')
      live = { [DT]: { ld: true } }
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'load_now', fleetId: 'F2' }, ACTOR))).code,
      ).toBe('UNIT_LOADED')
      live = { [DT]: { st: 'breakdown' } }
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1' }, ACTOR)))
          .status,
      ).toBe(409)
      live = {}
      await sql`UPDATE geofence SET is_active = false WHERE id = 'GF-DZ-B1'`
      expect(
        (await reject(svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1' }, ACTOR)))
          .status,
      ).toBe(409)
      expect(
        (
          await reject(
            svc.createOrder({ unitId: DT, kind: 'next_dump', dumpGeofenceId: 'GF-DZ-NOPE' }, ACTOR),
          )
        ).status,
      ).toBe(404)
      expect(
        (
          await reject(
            svc.createOrder({ unitId: 'GR-01', kind: 'next_dump', dumpGeofenceId: fleetDump }, ACTOR),
          )
        ).status,
      ).toBe(400)
    })
  })

  it('Batalkan: batal di DB, audit, worker dan simulator diberi tahu; kedua kali 409', async () => {
    await withFleetRollback(async (sql) => {
      await arrange(sql)
      const o = await svc.createOrder({ unitId: DT, kind: 'next_load', fleetId: 'F2' }, ACTOR)
      await sql`UPDATE dispatch_order SET status = 'in_progress' WHERE id = ${o.id}`
      await svc.cancelAssign(o.id, ACTOR)
      expect(await status(sql, o.id)).toBe('cancelled')
      expect((await audits(sql, o.id)).map((a) => a.action)).toEqual(['unit_assign', 'unit_assign_cancel'])
      expect(published).toContainEqual(
        expect.objectContaining({ type: 'order_cancelled', unitId: DT, orderId: o.id }),
      )
      expect(simSent).toContainEqual({ cmd: 'cancel_order', unitId: DT, orderId: o.id })
      expect((await reject(svc.cancelAssign(o.id, ACTOR))).status).toBe(409)
      expect((await svc.unitAssign(DT)).assignment?.pending ?? null).toBeNull()
    })
  })

  it('Batalkan menolak perintah yang bukan Next to dump/load', async () => {
    await withFleetRollback(async (sql) => {
      await arrange(sql)
      const o = await svc.createOrder({ unitId: DT, kind: 'go_to_workshop' }, ACTOR)
      expect((await reject(svc.cancelAssign(o.id, ACTOR))).status).toBe(409)
      expect(await status(sql, o.id)).toBe('sent')
    })
  })
})

// Tes Cari pengganti: kandidat, tugaskan sekali jalan, dan data kartu breakdown.
// Redis dan ops/sim di-mock; semua query ke DB lokal di dalam withFleetRollback (butuh `make infra && make seed`).
import { type Db, insertBreakdown } from '@fms/db'
import { asRootDb, dbReady, resetSeedFleetState, withFleetRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))

const NOW = '2026-11-05T02:00:00.000Z'
let live = liveSnapshotJson({ 'DT-204': { st: 'breakdown' } })
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (k: string) => (k === KEYS.liveSnapshot ? live : null)),
  hget: vi.fn(async () => NOW),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const uiEvents: { type: string; data: Record<string, unknown> }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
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

const { replacements, replace } = await import('./replacements.service')
const { openMoves } = await import('../dispatch/dispatch.repository')
const { listBoard } = await import('../breakdowns/breakdowns.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

beforeEach(() => {
  published.length = 0
  simSent.length = 0
  uiEvents.length = 0
  live = liveSnapshotJson({ 'DT-204': { st: 'breakdown' } })
})

async function setup(sql: Db) {
  current = sql
  await resetSeedFleetState(sql)
  // breakdown lain DT-204 dari histori seed tidak boleh ikut
  await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE unit_id = 'DT-204' AND status <> 'resolved'`
  const id = await insertBreakdown(sql, {
    unitId: 'DT-204',
    operatorId: null,
    categoryCode: 'B01',
    description: null,
    source: 'tablet',
    locationLabel: 'HR-01 KM 5,0',
    lon: null,
    lat: null,
    reportedAt: new Date(NOW),
  })
  if (id === null) throw new Error('breakdown test tidak tersimpan')
  return id
}

describe.skipIf(skip)('Cari pengganti (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('kandidat untuk DT-204: konteks F2, kandidat dari F1, FMX tanpa payload OB tidak bisa dipakai', async () => {
    await withFleetRollback(async (sql) => {
      await setup(sql)
      const v = await replacements('DT-204')
      if (v.kind !== 'truck') throw new Error(`kind ${v.kind}`)
      expect(v.fleet.id).toBe('F2')
      expect(v.plan.context.mfWithout).toBeCloseTo(1.198, 3)
      expect(v.plan.context.enough).toBe(true)
      // truk cadangan standby (seed 40 unit) didahulukan, lalu truk dari fleet lain
      expect(v.plan.candidates[0]?.group).toBe('standby')
      const other = v.plan.candidates.find((c) => c.group === 'other_fleet')
      expect(other?.source?.fleetId).toBe('F1')
      expect(other?.etaMin).not.toBeNull()
      expect(v.plan.unavailable).toContainEqual({
        unitId: 'DT-305',
        modelId: 'FMX440-8x4',
        reason: 'no_payload',
      })
    })
  })

  it('tugaskan: truk rusak keluar dari fleet, pengganti dapat perintah, kedua kali ditolak', async () => {
    await withFleetRollback(async (sql) => {
      const bd = await setup(sql)
      const res = await replace({ brokenUnitId: 'DT-204', replacementUnitId: 'DT-107' }, 'dispatcher')
      expect(res.breakdownId).toBe(bd)
      const [asg] = await sql<{ fleetId: string | null; breakdownId: number; reason: string }[]>`
        SELECT fleet_id, breakdown_id, reason FROM fleet_assignment WHERE unit_id = 'DT-204' AND ended_at IS NULL`
      expect(asg).toEqual({ fleetId: null, breakdownId: bd, reason: `Breakdown #${bd}, diganti DT-107` })
      const [o] = await sql<{ kind: string; fleetId: string; target: Record<string, unknown> }[]>`
        SELECT kind, fleet_id, target FROM dispatch_order WHERE unit_id = 'DT-107' AND status = 'sent'`
      expect(o?.kind).toBe('assign_fleet')
      expect(o?.fleetId).toBe('F2')
      expect(o?.target.replaces).toBe('DT-204')
      expect(published).toContainEqual(
        expect.objectContaining({ type: 'fleet_assigned', unitId: 'DT-204', fleetId: null }),
      )
      expect(simSent).toContainEqual({ cmd: 'assign_fleet', unitId: 'DT-204', fleetId: null })

      await expect(
        replace({ brokenUnitId: 'DT-204', replacementUnitId: 'DT-107' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 409, code: 'REPLACE_NO_FLEET' })
      const [n] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM dispatch_order
        WHERE kind = 'assign_fleet' AND status <> 'cancelled' AND (target->>'breakdownId')::bigint = ${bd}`
      expect(n?.n).toBe(1)

      const after = await replacements('DT-204')
      expect(after).toMatchObject({ kind: 'replaced', replacementUnitId: 'DT-107' })
      const card = (await listBoard(new Date('2000-01-01T00:00:00Z'))).find((b) => b.id === bd)
      expect(card?.unitClass).toBe('dump_truck')
      expect(card?.replacementUnitId).toBe('DT-107')
      expect(card?.returnFleetId).toBe('F2')

      // DT-107 dipindah lagi sebelum ritase pertama: worker menutup perintahnya sebagai selesai, kartunya tetap
      await sql`UPDATE dispatch_order SET status = 'completed' WHERE unit_id = 'DT-107' AND status = 'sent'`
      await sql`UPDATE fleet_assignment SET fleet_id = 'F1' WHERE unit_id = 'DT-107' AND ended_at IS NULL`
      const moved = (await listBoard(new Date('2000-01-01T00:00:00Z'))).find((b) => b.id === bd)
      expect(moved?.replacementUnitId).toBe('DT-107')
    })
  })

  it('perintah pindah fleet dan titik buang truk rusak ikut ditutup, perintah lainnya tetap', async () => {
    await withFleetRollback(async (sql) => {
      await setup(sql)
      const order = async (unitId: string, kind: string, status: string) => {
        const [r] = await sql<{ id: number }[]>`
          INSERT INTO dispatch_order (unit_id, kind, fleet_id, target, status, created_by, created_at)
          VALUES (${unitId}, ${kind}, 'F1', '{}'::jsonb, ${status}, 'dispatcher', ${NOW}) RETURNING id`
        return r?.id ?? 0
      }
      const accepted = await order('DT-204', 'assign_fleet', 'in_progress')
      const next = await order('DT-204', 'next_load', 'in_progress')
      const waiting = await order('DT-204', 'load_now', 'sent')
      const dumpNow = await order('DT-204', 'dump_now', 'in_progress')
      const nextDump = await order('DT-204', 'next_dump', 'in_progress')
      const cancelled = [next, waiting, dumpNow, nextDump]
      const workshop = await order('DT-204', 'go_to_workshop', 'in_progress')
      const other = await order('DT-201', 'assign_fleet', 'in_progress')
      await replace({ brokenUnitId: 'DT-204', replacementUnitId: 'DT-107' }, 'dispatcher')
      const rows = await sql<{ id: number; status: string; done: boolean }[]>`
        SELECT id, status, completed_at IS NOT NULL AS done FROM dispatch_order
        WHERE id IN ${sql([accepted, ...cancelled, workshop, other])} ORDER BY id`
      expect(rows).toEqual([
        // pindahnya sudah terjadi saat diterima: tetap tercatat sebagai pengganti di kartu breakdown lain
        { id: accepted, status: 'completed', done: true },
        ...cancelled.map((id) => ({ id, status: 'cancelled', done: false })),
        { id: workshop, status: 'in_progress', done: false },
        { id: other, status: 'in_progress', done: false },
      ])
      expect((await openMoves(sql)).filter((m) => m.unitId === 'DT-204')).toEqual([])
      // tablet membuang kartunya, simulator tidak menjalankannya lagi
      const told = uiEvents.filter((e) => e.data.status === 'cancelled').map((e) => e.data.id)
      expect(told.sort((a, b) => Number(a) - Number(b))).toEqual(cancelled)
      const simIds = simSent.flatMap((c) => (c.cmd === 'cancel_order' ? [c.orderId] : []))
      expect(simIds.sort((a, b) => a - b)).toEqual(cancelled)
      // worker melupakan pantauannya
      const opsIds = published.flatMap((e) => (e.type === 'order_cancelled' ? [Number(e.orderId)] : []))
      expect(opsIds.sort((a, b) => a - b)).toEqual(cancelled)
    })
  })

  it('pengganti yang tidak memenuhi syarat ditolak tanpa mengubah apa pun', async () => {
    await withFleetRollback(async (sql) => {
      await setup(sql)
      await expect(
        replace({ brokenUnitId: 'DT-204', replacementUnitId: 'DT-305' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 409, code: 'REPLACE_NOT_ELIGIBLE' })
      const [asg] = await sql<{ fleetId: string | null }[]>`
        SELECT fleet_id FROM fleet_assignment WHERE unit_id = 'DT-204' AND ended_at IS NULL`
      expect(asg?.fleetId).toBe('F2')
      const orders = await sql`SELECT id FROM dispatch_order WHERE unit_id = 'DT-305' AND status = 'sent'`
      expect(orders).toHaveLength(0)
    })
  })

  it('truk yang masih punya perintah pindah fleet belum diterima bukan kandidat', async () => {
    await withFleetRollback(async (sql) => {
      await setup(sql)
      await sql`INSERT INTO dispatch_order (unit_id, kind, fleet_id, target, status, created_by, created_at)
                VALUES ('DT-107', 'assign_fleet', 'F2', '{}'::jsonb, 'sent', 'dispatcher', ${NOW})`
      const v = await replacements('DT-204')
      if (v.kind !== 'truck') throw new Error(`kind ${v.kind}`)
      expect(v.plan.candidates.map((c) => c.unitId)).not.toContain('DT-107')
      await expect(
        replace({ brokenUnitId: 'DT-204', replacementUnitId: 'DT-107' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 409, code: 'REPLACE_NOT_ELIGIBLE' })
      const [n] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM dispatch_order WHERE unit_id = 'DT-107' AND status = 'sent'`
      expect(n?.n).toBe(1)
    })
  })

  it('jenis unit lain', async () => {
    await withFleetRollback(async (sql) => {
      current = sql
      await resetSeedFleetState(sql)
      expect(await replacements('DZ-01')).toMatchObject({ kind: 'not_needed', reason: 'unsupported' })
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE unit_id = 'DT-201' AND status <> 'resolved'`
      expect(await replacements('DT-201')).toMatchObject({ kind: 'not_needed', reason: 'not_in_breakdown' })
    })
  })
})

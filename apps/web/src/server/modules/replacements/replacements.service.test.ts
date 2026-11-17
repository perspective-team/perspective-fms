// Tes Cari pengganti: kandidat, tugaskan sekali jalan, dan data kartu breakdown.
// Redis dan ops/sim di-mock; semua query ke DB lokal di dalam withRollback (butuh `make infra && make seed`).
import { type Db, insertBreakdown } from '@fms/db'
import { asRootDb, dbReady, resetSeedFleetState, withRollback } from '@fms/db/test-db'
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

const { replacements, replace, returnLoader } = await import('./replacements.service')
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

  it('kandidat untuk DT-204: konteks F2, kandidat dari F1, FMX tidak bisa dipakai', async () => {
    await withRollback(async (sql) => {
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
        reason: 'model_incompatible',
      })
    })
  })

  it('tugaskan: truk rusak keluar dari fleet, pengganti dapat perintah, kedua kali ditolak', async () => {
    await withRollback(async (sql) => {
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
    })
  })

  it('pengganti yang tidak memenuhi syarat ditolak tanpa mengubah apa pun', async () => {
    await withRollback(async (sql) => {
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
    await withRollback(async (sql) => {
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
    await withRollback(async (sql) => {
      current = sql
      await resetSeedFleetState(sql)
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE unit_id = 'EX-02' AND status <> 'resolved'`
      expect(await replacements('EX-02')).toMatchObject({ kind: 'not_needed', reason: 'not_in_breakdown' })
      expect(await replacements('DZ-01')).toMatchObject({ kind: 'not_needed', reason: 'unsupported' })
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE unit_id = 'DT-201' AND status <> 'resolved'`
      expect(await replacements('DT-201')).toMatchObject({ kind: 'not_needed', reason: 'not_in_breakdown' })
    })
  })
})

describe.skipIf(skip)('Cari pengganti excavator (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function setupEx(sql: Db) {
    current = sql
    live = liveSnapshotJson({ 'EX-02': { st: 'breakdown' } })
    await resetSeedFleetState(sql)
    await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE unit_id = 'EX-02' AND status <> 'resolved'`
    const id = await insertBreakdown(sql, {
      unitId: 'EX-02',
      operatorId: null,
      categoryCode: 'B01',
      description: null,
      source: 'dispatcher',
      locationLabel: 'Pit Selatan',
      lon: null,
      lat: null,
      reportedAt: new Date(NOW),
    })
    if (id === null) throw new Error('breakdown test tidak tersimpan')
    return id
  }

  const fleet = async (sql: Db, id: string) => {
    const [f] = await sql<{ loaderUnitId: string; isActive: boolean; calibration: { load_min: number } }[]>`
      SELECT loader_unit_id, is_active, calibration FROM fleet WHERE id = ${id}`
    return f
  }
  const areas = async (sql: Db) =>
    Object.fromEntries(
      (
        await sql<{ id: string; loaderUnitId: string | null }[]>`
          SELECT id, loader_unit_id FROM geofence WHERE type = 'loading' AND id LIKE 'GF-LZ-0%' ORDER BY id`
      ).map((r) => [r.id, r.loaderUnitId]),
    )

  it('kandidat EX-02: EX-05 bebas dulu, lalu dari fleet lain; PC2000 tidak bisa memuat HD465', async () => {
    await withRollback(async (sql) => {
      const bd = await setupEx(sql)
      const v = await replacements('EX-02')
      if (v.kind !== 'loader') throw new Error(`kind ${v.kind}`)
      expect(v.breakdownId).toBe(bd)
      expect(v.fleet.id).toBe('F2')
      expect(v.plan.candidates.map((c) => c.unitId)).toEqual(['EX-05', 'EX-03', 'EX-04'])
      expect(v.plan.candidates[0]).toMatchObject({ group: 'idle', source: null })
      expect(v.plan.candidates[0]?.targetMfAfter).toBeCloseTo(1.5, 1)
      expect(v.plan.candidates[2]?.source).toEqual({
        fleetId: 'F4',
        fleetName: expect.any(String),
        trucks: 4,
      })
      expect(v.plan.unavailable).toContainEqual({
        unitId: 'EX-01',
        modelId: 'PC2000-8',
        reason: 'model_incompatible',
      })
    })
  })

  it('ganti dengan EX-05, kedua kali ditolak, lalu kembalikan setelah selesai', async () => {
    await withRollback(async (sql) => {
      const bd = await setupEx(sql)
      const seedCal = (await fleet(sql, 'F2'))?.calibration
      const res = await replace({ brokenUnitId: 'EX-02', replacementUnitId: 'EX-05' }, 'dispatcher')
      expect(res).toMatchObject({ kind: 'loader', breakdownId: bd, replacementUnitId: 'EX-05', orders: [] })
      expect(await fleet(sql, 'F2')).toMatchObject({ loaderUnitId: 'EX-05', isActive: true })
      expect((await fleet(sql, 'F2'))?.calibration.load_min).toBe(3.2)
      expect(await areas(sql)).toMatchObject({ 'GF-LZ-02': 'EX-05', 'GF-LZ-05': null })
      expect(simSent).toContainEqual({ cmd: 'fleets_changed' })
      expect(published).toContainEqual(expect.objectContaining({ type: 'fleet_changed', fleetId: 'F2' }))

      await expect(
        replace({ brokenUnitId: 'EX-02', replacementUnitId: 'EX-04' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 409, code: 'REPLACE_ALREADY' })
      expect(await replacements('EX-02')).toMatchObject({ kind: 'replaced', replacementUnitId: 'EX-05' })
      const card = (await listBoard(new Date('2000-01-01T00:00:00Z'))).find((b) => b.id === bd)
      expect(card).toMatchObject({ unitClass: 'excavator', replacementUnitId: 'EX-05', returnFleetId: 'F2' })

      await expect(returnLoader(bd, 'dispatcher')).rejects.toMatchObject({
        status: 409,
        code: 'REPLACE_RETURN_NOT_READY',
      })
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE id = ${bd}`
      expect(await returnLoader(bd, 'dispatcher')).toEqual({ id: 'F2' })
      expect(await fleet(sql, 'F2')).toMatchObject({ loaderUnitId: 'EX-02', calibration: seedCal })
      expect(await areas(sql)).toMatchObject({ 'GF-LZ-02': 'EX-02', 'GF-LZ-05': 'EX-05' })
      const after = (await listBoard(new Date('2000-01-01T00:00:00Z'))).find((b) => b.id === bd)
      expect(after).toMatchObject({ replacementUnitId: 'EX-05', returnFleetId: null })
      await expect(returnLoader(bd, 'dispatcher')).rejects.toMatchObject({ status: 404 })
    })
  })

  it('dari fleet lain: F4 nonaktif, truknya dapat perintah ke tanpa fleet, F4 tetap nonaktif setelah kembali', async () => {
    await withRollback(async (sql) => {
      const bd = await setupEx(sql)
      const res = await replace({ brokenUnitId: 'EX-02', replacementUnitId: 'EX-04' }, 'dispatcher')
      if (res.kind !== 'loader') throw new Error(res.kind)
      expect(res.orders.map((o) => o.unitId).sort()).toEqual(['DT-210', 'DT-211', 'DT-212', 'DT-213'])
      expect(res.skipped).toEqual([])
      expect(await fleet(sql, 'F4')).toMatchObject({ isActive: false, loaderUnitId: 'EX-04' })
      expect(await fleet(sql, 'F2')).toMatchObject({ loaderUnitId: 'EX-04' })
      expect(await areas(sql)).toMatchObject({ 'GF-LZ-02': 'EX-04', 'GF-LZ-04': null })
      const orders = await sql<{ fleetId: string | null }[]>`
        SELECT fleet_id FROM dispatch_order WHERE unit_id = 'DT-210' AND kind = 'assign_fleet' AND status = 'sent'`
      expect(orders).toEqual([{ fleetId: null }])

      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE id = ${bd}`
      await returnLoader(bd, 'dispatcher')
      expect(await areas(sql)).toMatchObject({ 'GF-LZ-02': 'EX-02', 'GF-LZ-04': 'EX-04' })
      expect(await fleet(sql, 'F4')).toMatchObject({ isActive: false })
    })
  })

  it('kandidat tidak memenuhi syarat dan fleet yang sudah diubah lewat Setting fleet: 409', async () => {
    await withRollback(async (sql) => {
      const bd = await setupEx(sql)
      await expect(
        replace({ brokenUnitId: 'EX-02', replacementUnitId: 'EX-01' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 409, code: 'REPLACE_NOT_ELIGIBLE' })
      expect((await fleet(sql, 'F2'))?.loaderUnitId).toBe('EX-02')

      await replace({ brokenUnitId: 'EX-02', replacementUnitId: 'EX-05' }, 'dispatcher')
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = ${NOW} WHERE id = ${bd}`
      await sql`UPDATE fleet SET loader_unit_id = 'EX-02' WHERE id = 'F2'`
      await expect(returnLoader(bd, 'dispatcher')).rejects.toMatchObject({
        status: 409,
        code: 'REPLACE_RETURN_CHANGED',
      })
    })
  })
})

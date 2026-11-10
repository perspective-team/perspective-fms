// Tes estimasi unit ready (D-13): tersimpan + audit_log, status tidak berubah, papan lain diberi tahu lewat
// breakdown_updated tanpa `status`, jam lewat / terlalu jauh ditolak. DB lokal lewat withRollback.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const NOW = new Date('2020-03-02T05:00:00.000Z') // 13.00 WITA
vi.mock('@/server/redis', () => ({
  redis: () => ({ get: vi.fn(async () => null), hget: vi.fn(async () => NOW.toISOString()) }),
}))
const publishUi = vi.fn(async (_ev: unknown, _unitId?: string) => {})
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  sendSim: vi.fn(async () => {}),
  publishUi: (ev: unknown, unitId?: string) => publishUi(ev, unitId),
}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { update } = await import('./breakdowns.service')
const { getBreakdown } = await import('./breakdowns.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

beforeEach(() => publishUi.mockClear())

describe.skipIf(skip)('estimasi unit ready (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function seed(sql: Db) {
    current = sql
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO breakdown (unit_id, category_code, source, status, reported_at)
      VALUES ('DT-103', 'B01', 'dispatcher', 'in_repair', ${new Date(NOW.getTime() - 3_600_000)})
      RETURNING id`
    return r?.id ?? 0
  }

  it('tersimpan dengan nama pengubah, audit tercatat, status tetap, papan diberi tahu', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql)
      const eta = '2020-03-02T06:30:00.000Z'
      expect(await update(id, { action: 'set_eta', etaAt: eta }, 'dispatcher')).toEqual({
        id,
        status: 'in_repair',
        readyEtaAt: eta,
      })
      const b = await getBreakdown(id)
      expect(b?.readyEtaAt).toBe(eta)
      expect(b?.readyEtaByName).toBeTruthy()
      expect(b?.status).toBe('in_repair')
      const audit = await sql<{ actor: string; data: { from: string | null; to: string } }[]>`
        SELECT actor, data FROM audit_log WHERE action = 'breakdown.eta' AND entity_id = ${String(id)}`
      expect(audit).toEqual([{ actor: 'dispatcher', data: { from: null, to: eta } }])
      expect(publishUi).toHaveBeenCalledWith(
        { type: 'breakdown_updated', data: { id, unitId: 'DT-103', kind: 'eta' } },
        'DT-103',
      )
    })
  })

  it('jam sudah lewat atau lebih dari 7 hari: ditolak', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql)
      await expect(
        update(id, { action: 'set_eta', etaAt: '2020-03-02T04:00:00.000Z' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 400 })
      await expect(
        update(id, { action: 'set_eta', etaAt: '2020-03-10T05:00:00.000Z' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 400 })
      expect((await getBreakdown(id))?.readyEtaAt).toBeNull()
    })
  })
})

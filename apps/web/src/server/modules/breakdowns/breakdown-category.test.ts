// Tes kategori dipilih belakangan: laporan tablet masuk B09, dispatcher/mekanik memilih kategori asli (juga setelah
// selesai), kode tak dikenal ditolak, papan diberi tahu tanpa `status`. HM breakdown ikut terbaca. DB lokal lewat withRollback.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateBreakdownSchema } from './breakdowns.schema'

vi.mock('server-only', () => ({}))

const NOW = new Date('2020-03-02T05:00:00.000Z')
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

describe('skema set_category', () => {
  it('kode kategori wajib format Bnn', () => {
    expect(updateBreakdownSchema.safeParse({ action: 'set_category', categoryCode: 'B03' }).success).toBe(
      true,
    )
    expect(updateBreakdownSchema.safeParse({ action: 'set_category', categoryCode: 'X1' }).success).toBe(
      false,
    )
    expect(updateBreakdownSchema.safeParse({ action: 'set_category' }).success).toBe(false)
  })
})

describe.skipIf(skip)('kategori breakdown dipilih belakangan (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function seed(sql: Db, status: string) {
    current = sql
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at,
                             hm_at_report, engine_seconds)
      VALUES ('DT-103', 'B09', 'tablet', ${status}, ${new Date(NOW.getTime() - 3_600_000)},
              ${status === 'resolved' ? NOW : null}, 10884.3, 480)
      RETURNING id`
    return r?.id ?? 0
  }

  it('B09 diganti kategori asli, status tetap, papan diberi tahu tanpa status', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'in_repair')
      expect(await update(id, { action: 'set_category', categoryCode: 'B03' }, 'dispatcher')).toEqual({
        id,
        status: 'in_repair',
        categoryCode: 'B03',
      })
      const b = await getBreakdown(id)
      expect(b?.categoryCode).toBe('B03')
      expect(b?.status).toBe('in_repair')
      expect(b?.hmAtReport).toBe(10884.3)
      expect(b?.engineSeconds).toBe(480)
      expect(publishUi).toHaveBeenCalledWith(
        { type: 'breakdown_updated', data: { id, unitId: 'DT-103', kind: 'category' } },
        'DT-103',
      )
    })
  })

  it('boleh dikoreksi setelah selesai, kode tak dikenal ditolak', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'resolved')
      await update(id, { action: 'set_category', categoryCode: 'B02' }, 'dispatcher')
      expect((await getBreakdown(id))?.categoryCode).toBe('B02')
      await expect(
        update(id, { action: 'set_category', categoryCode: 'B99' }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 400 })
      expect((await getBreakdown(id))?.categoryCode).toBe('B02')
    })
  })
})

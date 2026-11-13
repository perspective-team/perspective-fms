// Tes HM breakdown manual (Abel 14 Nov): tersimpan + sumber manual + audit_log, HM selesai cuma setelah selesai,
// HM selesai < HM lapor ditolak. DB lokal lewat withRollback.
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

describe.skipIf(skip)('HM breakdown manual (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function seed(sql: Db, status: string, hm: number | null = null, hmEnd: number | null = null) {
    current = sql
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, hm_at_report, hm_at_resolve, resolved_at)
      VALUES ('DT-103', 'B01', 'dispatcher', ${status}, ${new Date(NOW.getTime() - 3_600_000)}, ${hm}, ${hmEnd},
              ${status === 'resolved' ? NOW : null})
      RETURNING id`
    return r?.id ?? 0
  }

  it('HM lapor diisi manual: tersimpan, sumber manual, audit tercatat, papan diberi tahu', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'in_repair')
      expect((await getBreakdown(id))?.hmSource).toBe('auto')
      await update(id, { action: 'set_hm', hmAtReport: 15780.2 }, 'dispatcher')
      const b = await getBreakdown(id)
      expect(b).toMatchObject({
        hmAtReport: 15780.2,
        hmAtResolve: null,
        hmSource: 'manual',
        status: 'in_repair',
      })
      const audit = await sql<{ data: unknown }[]>`
        SELECT data FROM audit_log WHERE action = 'breakdown.hm' AND entity_id = ${String(id)}`
      expect(audit).toEqual([
        {
          data: {
            from: { hmAtReport: null, hmAtResolve: null },
            to: { hmAtReport: 15780.2, hmAtResolve: null },
          },
        },
      ])
      expect(publishUi).toHaveBeenCalledWith(
        { type: 'breakdown_updated', data: { id, unitId: 'DT-103', kind: 'hm' } },
        'DT-103',
      )
    })
  })

  it('koreksi setelah selesai: HM selesai boleh diubah, lebih kecil dari HM lapor ditolak', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'resolved', 100, 101.5)
      await update(id, { action: 'set_hm', hmAtReport: 100.2, hmAtResolve: 102 }, 'dispatcher')
      expect(await getBreakdown(id)).toMatchObject({
        hmAtReport: 100.2,
        hmAtResolve: 102,
        hmSource: 'manual',
      })
      await expect(
        update(id, { action: 'set_hm', hmAtReport: 103, hmAtResolve: 102 }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 400 })
      // HM selesai tidak dikirim: nilai lama tetap dan ikut dicek
      await expect(update(id, { action: 'set_hm', hmAtReport: 103 }, 'dispatcher')).rejects.toMatchObject({
        status: 400,
      })
    })
  })

  it('HM selesai sebelum breakdown selesai: ditolak', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'in_repair', 100)
      await expect(
        update(id, { action: 'set_hm', hmAtReport: 100, hmAtResolve: 101 }, 'dispatcher'),
      ).rejects.toMatchObject({ status: 400 })
      expect((await getBreakdown(id))?.hmSource).toBe('auto')
    })
  })
})

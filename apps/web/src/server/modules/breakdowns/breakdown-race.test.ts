// Tes audit #20: tahap breakdown dari dua layar bersamaan, yang pertama menang. DB lokal lewat withRollback.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import type { SimCommand } from '@fms/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const NOW = new Date('2020-03-02T05:00:00.000Z')
vi.mock('@/server/redis', () => ({
  redis: () => ({ get: vi.fn(async () => null), hget: vi.fn(async () => NOW.toISOString()) }),
}))
const simSent: SimCommand[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async () => {}),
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

beforeEach(() => {
  simSent.length = 0
})

describe.skipIf(skip)('tahap breakdown bersamaan (DB sungguhan)', () => {
  async function seed(sql: Db, status: string, assignedTo: string | null = null) {
    current = sql
    await sql`UPDATE breakdown SET status = 'resolved', resolved_at = reported_at WHERE unit_id = 'DT-107' AND status <> 'resolved'`
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, assigned_to, geom)
      VALUES ('DT-107', 'B01', 'dispatcher', ${status}, ${new Date(NOW.getTime() - 3_600_000)}, ${assignedTo},
              ST_SetSRID(ST_MakePoint(117.1, -0.5), 4326))
      RETURNING id`
    return r?.id ?? 0
  }

  it('dua mekanik ditugaskan bersamaan: satu menang, yang kalah 409 tanpa LV kedua jalan', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'acknowledged')
      const res = await Promise.allSettled([
        update(id, { action: 'dispatch', assignee: 'LV-01' }, 'maintenance'),
        update(id, { action: 'dispatch', assignee: 'LV-02' }, 'dispatcher'),
      ])
      expect(res.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
      const lost = res.find((r) => r.status === 'rejected') as PromiseRejectedResult
      expect(lost.reason).toMatchObject({ status: 409 })
      const b = await getBreakdown(id)
      expect(simSent.filter((c) => c.cmd === 'go_to').map((c) => c.unitId)).toEqual([b?.assignedTo])
    })
  })

  it('layar basi: tahap yang dibaca sudah berubah, tidak ditulis', async () => {
    await withRollback(async (sql) => {
      const id = await seed(sql, 'mechanic_dispatched', 'LV-01')
      const p = update(id, { action: 'start_repair' }, 'dispatcher')
      // orang lain mengganti mekanik di antara baca dan tulis
      await sql`UPDATE breakdown SET assigned_to = 'LV-02' WHERE id = ${id}`
      await expect(p).rejects.toMatchObject({ status: 409 })
      expect((await getBreakdown(id))?.status).toBe('mechanic_dispatched')
    })
  })
})

// Daftar perintah papan Dispatch ke DB lokal, di dalam withFleetRollback (butuh `make infra && make seed`).
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))

const repo = await import('./dispatch.repository')
const ready = await dbReady()

describe.skipIf(!ready && Boolean(process.env.CI))('recentOrders (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('perintah terbuka terbaru tiap truk ikut semua, batas 60 baris cuma untuk yang sudah selesai', () =>
    withFleetRollback(async (sql) => {
      bindTx(sql)
      try {
        await sql`DELETE FROM dispatch_order`
        const add = (n: number, unit: string, status: string, from: string) => sql`
          INSERT INTO dispatch_order (unit_id, kind, status, created_at)
          SELECT ${unit} || i, 'standby', ${status}, ${from}::timestamptz + i * interval '1 second' FROM generate_series(1, ${n}) i`
        await sql`INSERT INTO unit (id, model_id, class)
                  SELECT 'UJI-' || i, model_id, class FROM unit, generate_series(1, 70) i WHERE id = 'DT-101'`
        // perintah lama yang tidak pernah ditutup: tidak ikut, jadi daftar tidak tumbuh terus
        await add(70, 'UJI-', 'in_progress', '2030-02-01T00:00:00Z')
        await add(65, 'UJI-', 'sent', '2030-03-01T00:00:00Z')
        await add(70, 'UJI-', 'completed', '2030-03-02T01:00:00Z')
        await add(5, 'UJI-', 'cancelled', '2030-03-01T00:30:00Z')
        const rows = await repo.recentOrders(new Date('2030-03-02T00:00:00Z'))
        const n = (s: string) => rows.filter((r) => r.status === s).length
        expect([n('sent'), n('in_progress'), n('completed'), n('cancelled')]).toEqual([65, 5, 60, 0])
        const open = rows.filter((r) => r.status !== 'completed')
        expect(new Set(open.map((r) => r.unitId)).size).toBe(70)
        const at = rows.map((r) => r.createdAt)
        expect(at).toEqual([...at].sort().reverse())
      } finally {
        bindTx(null)
      }
    }))
})

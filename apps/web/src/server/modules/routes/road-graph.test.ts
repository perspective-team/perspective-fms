// Cache graf jalan lintas instance web (#36): jalan diubah proses lain = graf dibangun ulang paling lama 5 detik kemudian.
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const tx = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/server/db', async () => {
  const { asRootDb } = await import('@fms/db/test-db')
  return {
    db: () => {
      if (!tx.current) throw new Error('transaksi tes belum dibuka')
      return asRootDb(tx.current as Db)
    },
  }
})

const { roadGraph, resetRoadGraph } = await import('./road-graph')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

afterEach(() => {
  vi.useRealTimers()
  resetRoadGraph()
})

describe.skipIf(skip)('roadGraph cache', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('ruas ditutup tanpa resetRoadGraph (instance lain): graf lama dipakai < 5 detik, lalu dibangun ulang', async () => {
    await withFleetRollback(async (sql) => {
      tx.current = sql
      try {
        vi.useFakeTimers({ toFake: ['Date'] })
        const a = await roadGraph()
        expect(a.edges.get('E03')?.active).toBe(true)
        await sql`UPDATE road_segment SET is_active = false, updated_at = clock_timestamp() WHERE id = 'E03'`
        expect(await roadGraph()).toBe(a)
        vi.setSystemTime(Date.now() + 6_000)
        const b = await roadGraph()
        expect(b).not.toBe(a)
        expect(b.edges.get('E03')?.active).toBe(false)
        vi.setSystemTime(Date.now() + 6_000)
        expect(await roadGraph()).toBe(b)
      } finally {
        tx.current = null
      }
    })
  })
})

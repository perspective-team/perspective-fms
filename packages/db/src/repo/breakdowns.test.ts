// Tes integrasi: butuh DB lokal yang sudah dimigrasi. Semua data uji di dalam withRollback.
import { describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { insertBreakdown, type NewBreakdown } from './breakdowns'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const bd = (unitId: string): NewBreakdown => ({
  unitId,
  operatorId: null,
  categoryCode: 'B01',
  description: null,
  source: 'dispatcher',
  locationLabel: null,
  lon: null,
  lat: null,
  reportedAt: new Date('2026-11-08T01:00:00Z'),
})

describe.skipIf(skip)('insertBreakdown', () => {
  it('satu breakdown terbuka per unit: laporan kedua dapat null, sesudah selesai boleh lagi', async () => {
    await withRollback(async (sql) => {
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = now() WHERE unit_id = 'DT-101' AND status <> 'resolved'`
      const first = await insertBreakdown(sql, bd('DT-101'))
      expect(first).toEqual(expect.any(Number))
      expect(await insertBreakdown(sql, bd('DT-101'))).toBeNull()
      await sql`UPDATE breakdown SET status = 'resolved', resolved_at = now() WHERE id = ${first}`
      expect(await insertBreakdown(sql, bd('DT-101'))).toEqual(expect.any(Number))
    })
  })
})

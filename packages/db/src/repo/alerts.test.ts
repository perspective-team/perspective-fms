// Tes integrasi: butuh DB lokal yang sudah dimigrasi. Semua data uji di dalam withRollback.
import { describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { insertAlertOnce, type NewAlert } from './alerts'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const alert = (over: Partial<NewAlert>): NewAlert => ({
  type: 'left_dump_loaded',
  severity: 'warning',
  unitId: 'DT-101',
  title: 'DT-101 keluar Disposal Timur masih bermuatan',
  targetRoles: ['dispatcher'],
  createdAt: new Date('2020-03-02T01:00:00Z'),
  ...over,
})

describe.skipIf(skip)('insertAlertOnce', () => {
  it('replay alert yang sama (tipe + unit + waktu) tidak menggandakan', async () => {
    await withRollback(async (sql) => {
      expect(await insertAlertOnce(sql, alert({}))).toMatchObject({
        type: 'left_dump_loaded',
        unitId: 'DT-101',
      })
      expect(await insertAlertOnce(sql, alert({}))).toBeNull()
      // tipe, unit, atau waktu lain tetap jadi alert baru
      expect(await insertAlertOnce(sql, alert({ type: 'fatigue', severity: 'critical' }))).not.toBeNull()
      expect(await insertAlertOnce(sql, alert({ unitId: 'DT-102' }))).not.toBeNull()
      expect(
        await insertAlertOnce(sql, alert({ createdAt: new Date('2020-03-02T01:00:02Z') })),
      ).not.toBeNull()
      const [row] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM alert WHERE created_at >= '2020-03-02' AND created_at < '2020-03-03'`
      expect(row?.n).toBe(4)
    })
  })
})

// Tes integrasi: worker memuat jadwal shift dari DB (withRollback), memasang penahan proses, dan
// menulis salinan JSON untuk simulator. Butuh `make migrate && pnpm seed`.
import { dbReady, withRollback } from '@fms/db/test-db'
import { currentShiftSchedule, INITIAL_SCHEDULE, setShiftSchedule } from '@fms/domain'
import { channelsFor, KEYS, shiftScheduleWireSchema } from '@fms/shared'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadScheduleIntoProcess } from './shift-schedule'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

afterEach(() => setShiftSchedule(INITIAL_SCHEDULE))

describe.skipIf(skip)('loadScheduleIntoProcess (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && pnpm seed`, lalu ulangi tes ini.')
  })

  async function withVA<T>(fn: (sql: Parameters<Parameters<typeof withRollback>[0]>[0]) => Promise<T>) {
    return withRollback(async (sql) => {
      await sql`DELETE FROM shift_schedule WHERE effective_from <> '-infinity'`
      await sql`
        INSERT INTO shift_schedule
          (effective_from, transition_start, ds_start, ns_start, ds_ishoma_start, ns_ishoma_start)
        VALUES ('2026-11-07T23:00:00Z', '2026-11-07T10:00:00Z', '07:00', '19:00', '12:30', '00:30')`
      return fn(sql)
    })
  }

  it('muat, pasang penahan, tulis salinan, kabari simulator', async () => {
    await withVA(async (sql) => {
      const redis = { set: vi.fn(async () => 'OK' as const), publish: vi.fn(async () => 1) }
      const s = await loadScheduleIntoProcess(sql, redis, { channels: channelsFor('bka'), notifySim: true })
      expect(s).toHaveLength(2)
      expect(currentShiftSchedule()).toBe(s)
      expect(redis.set).toHaveBeenCalledTimes(1)
      const [key, json] = redis.set.mock.calls[0] as unknown as [string, string]
      expect(key).toBe(KEYS.shiftSchedule)
      const wire = shiftScheduleWireSchema.parse(JSON.parse(json))
      expect(wire).toHaveLength(2)
      expect(wire[1]).toMatchObject({ effectiveFrom: '2026-11-07T23:00:00.000Z', dsStart: '07:00' })
      expect(redis.publish).toHaveBeenCalledWith('bka:cmd:sim', '{"cmd":"shift_schedule"}')
    })
  })

  it('notifySim false: tidak publish', async () => {
    await withVA(async (sql) => {
      const redis = { set: vi.fn(async () => 'OK' as const), publish: vi.fn(async () => 1) }
      await loadScheduleIntoProcess(sql, redis, { channels: channelsFor('bka'), notifySim: false })
      expect(redis.set).toHaveBeenCalledTimes(1)
      expect(redis.publish).not.toHaveBeenCalled()
    })
  })
})

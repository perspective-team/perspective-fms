// Redis lokal project ini, nomor 15 (nomor tes, sama dengan `make mapconv-test`).
import { KEYS, STREAMS } from '@fms/shared'
import { loadRootEnv } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { describe, expect, it } from 'vitest'
import { clearLiveState } from './live-state'

loadRootEnv()

describe.skipIf(!process.env.REDIS_URL)('clearLiveState', () => {
  it('cuma menghapus state live di nomor Redis miliknya, versi hak akses tidak disentuh', async () => {
    const own = createRedis('seed-test', { db: 15 })
    const other = createRedis('seed-test', { db: 0 })
    const live = `live:test:${process.pid}`
    try {
      await own.set(live, '1')
      await other.set(live, '1', 'EX', 60)
      await own.set(KEYS.simState, '1')
      await own.xadd(STREAMS.ops, '*', 'd', '1')
      await own.del(KEYS.accessVersion, KEYS.shiftScheduleVersion)

      await clearLiveState(own)

      expect(await own.exists(live, KEYS.simState, STREAMS.ops, KEYS.accessVersion)).toBe(0)
      expect(await own.get(KEYS.shiftScheduleVersion)).toBe('1')
      expect(await other.get(live)).toBe('1')
    } finally {
      await own.del(live, KEYS.shiftScheduleVersion)
      await other.del(live)
      own.disconnect()
      other.disconnect()
    }
  })
})

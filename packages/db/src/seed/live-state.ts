import { KEYS, STREAMS } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'

/** Data live di nomor Redis milik site ini ikut dibersihkan supaya simulator & worker mulai dari kondisi seed. */
export async function clearLiveState(redis: Redis): Promise<void> {
  try {
    const liveKeys = await redis.keys('live:*')
    await redis.del(
      STREAMS.telemetryRaw,
      STREAMS.ops,
      KEYS.simState,
      KEYS.simClock,
      KEYS.workerState,
      KEYS.shiftSchedule,
      ...liveKeys,
    )
    // jadwal shift baru dari seed: cache di web dimuat ulang
    await redis.incr(KEYS.shiftScheduleVersion)
    console.info('State live di Redis dibersihkan. Restart `make dev` kalau sedang jalan.')
  } catch (err) {
    console.warn('Redis tidak bisa dibersihkan (lewati):', err instanceof Error ? err.message : err)
  }
}

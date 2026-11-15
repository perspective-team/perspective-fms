import 'server-only'
import type { Redis } from '@fms/shared/redis'
import { redis } from './redis'

/** Status ioredis saat tidak tersambung: perintah baru cuma masuk antrian. */
const DOWN = new Set(['wait', 'connecting', 'reconnecting', 'close', 'end'])

/**
 * Klien Redis kalau tersambung, kalau tidak null. Untuk perintah yang punya fallback: saat Redis mati perintah
 * ioredis antri selamanya (maxRetriesPerRequest: null), jadi `.catch()` tidak pernah jalan dan request hang.
 */
export function readyRedis(): Redis | null {
  const r = redis()
  return DOWN.has(r.status) ? null : r
}

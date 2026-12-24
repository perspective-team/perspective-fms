import 'server-only'
import { createRedis, type Redis } from '@fms/shared/redis'

const g = globalThis as unknown as { __fmsRedis?: Redis }

/** Koneksi Redis untuk perintah biasa (bukan subscriber). Satu per proses. */
export function redis(): Redis {
  if (!g.__fmsRedis) g.__fmsRedis = createRedis('web', { db: 0 })
  return g.__fmsRedis
}

/** Factory koneksi Redis (ioredis) dengan reconnect backoff. Hanya untuk server. */
import { Redis, type RedisOptions } from 'ioredis'

export function createRedis(name: string, opts: RedisOptions = {}): Redis {
  const url = process.env.REDIS_URL
  if (!url) throw new Error('REDIS_URL belum di-set. Salin .env.example ke .env lalu jalankan `make infra`.')
  return new Redis(url, {
    connectionName: `fms-${name}`,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(200 * 2 ** Math.min(times, 6), 10_000),
    ...opts,
  })
}

export type { Redis }

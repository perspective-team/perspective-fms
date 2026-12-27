/** Factory koneksi Redis (ioredis) dengan reconnect backoff. Hanya untuk server. */
import { Redis, type RedisOptions } from 'ioredis'

/** `db`: nomor Redis milik site (`processSite().redisDb`), atau 0 untuk data semua site. */
export function createRedis(name: string, opts: RedisOptions & { db: number }): Redis {
  const url = process.env.REDIS_URL
  if (!url) throw new Error('REDIS_URL belum di-set. Salin .env.example ke .env lalu jalankan `make infra`.')
  // ioredis mengutamakan nomor di alamat daripada opsi `db`, jadi site ini akan diam-diam memakai nomor lain.
  // Ditanyakan ke ioredis sendiri supaya semua bentuk alamat (`/3`, `?db=3`) tertangkap. 0.5: nomor di alamat selalu
  // dibaca parseInt, jadi tidak mungkin sama.
  if (new Redis(url, { lazyConnect: true, db: 0.5 }).options.db !== 0.5)
    throw new Error(
      'REDIS_URL di .env tidak boleh memuat nomor database. Hapus `/<nomor>` atau `?db=` di ujungnya.',
    )
  return new Redis(url, {
    connectionName: `fms-${name}`,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(200 * 2 ** Math.min(times, 6), 10_000),
    ...opts,
  })
}

export type { Redis }

import 'server-only'
import { createRedis, type Redis } from '@fms/shared/redis'
import { currentSite, perSite } from './site-context'

const g = globalThis as unknown as { __fmsCoreRedis?: Redis }

/** Koneksi Redis site yang sedang dikerjakan, untuk perintah biasa (bukan subscriber). Satu per site per proses. */
export const redis: () => Redis = perSite('redis', () => {
  // dibuka lebih awal supaya sudah tersambung saat login pertama: tanpa koneksi siap, pembatas login dilewati
  coreRedis()
  return createRedis('web', { db: currentSite().redisDb })
})

/** Redis nomor 0: data yang berlaku untuk semua site (versi hak akses, pembatas login). Tanpa konteks site. */
export function coreRedis(): Redis {
  g.__fmsCoreRedis ??= createRedis('web-core', { db: 0 })
  return g.__fmsCoreRedis
}

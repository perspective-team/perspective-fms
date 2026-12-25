import 'server-only'
import type { Redis } from '@fms/shared/redis'

/** Redis tidak tersedia: cache dimuat ulang dari DB paling lama tiap 30 detik. */
export const CACHE_FALLBACK_MS = 30_000
/** Batas tunggu baca versi di Redis (ioredis `maxRetriesPerRequest: null` bisa menggantung selamanya). */
export const VERSION_TIMEOUT_MS = 300

export const UNAVAILABLE = Symbol('unavailable')
export type Version = string | null | typeof UNAVAILABLE

/** Versi cache di Redis, atau UNAVAILABLE kalau Redis belum siap, error, atau lambat. */
export async function readVersion(client: () => Redis, key: string): Promise<Version> {
  try {
    const r = client()
    if (r.status !== 'ready') return UNAVAILABLE
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof UNAVAILABLE>((resolve) => {
      timer = setTimeout(() => resolve(UNAVAILABLE), VERSION_TIMEOUT_MS)
    })
    try {
      return await Promise.race([r.get(key), timeout])
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return UNAVAILABLE
  }
}

/** `version: undefined` = dimuat saat Redis tidak tersedia. */
export function needsReload(
  cache: { version: string | null | undefined; loadedAt: number },
  v: Version,
): boolean {
  if (v === UNAVAILABLE) return Date.now() - cache.loadedAt >= CACHE_FALLBACK_MS
  return cache.version === undefined || cache.version !== v
}

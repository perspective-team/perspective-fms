import 'server-only'
import { loadAccessMap, loadRoles } from '@fms/db'
import { canAccess } from '@fms/domain'
import { ACCESS_KEYS, type AccessKey, type AccessMap, KEYS, type RoleInfo } from '@fms/shared'
import { currentUser } from '@/server/auth/session'
import { core } from '@/server/core-db'
import { logger } from '@/server/logger'
import { coreRedis } from '@/server/redis'

/** Redis tidak tersedia: hak akses dimuat ulang dari DB paling lama tiap 30 detik. */
export const ACCESS_FALLBACK_MS = 30_000
/** Batas tunggu baca versi di Redis (ioredis `maxRetriesPerRequest: null` bisa menggantung selamanya). */
export const ACCESS_VERSION_TIMEOUT_MS = 300

/** `version: undefined` = dimuat saat Redis tidak tersedia. */
type Cache = { map: AccessMap; roles: RoleInfo[]; version: string | null | undefined; loadedAt: number }

const g = globalThis as unknown as {
  __fmsAccess?: Cache | null
  __fmsAccessLoading?: Promise<Cache> | null
}

const UNAVAILABLE = Symbol('unavailable')

/** Versi hak akses di Redis nomor 0 (satu untuk semua site), atau UNAVAILABLE kalau Redis belum siap, error, atau lambat. */
async function readVersion(): Promise<string | null | typeof UNAVAILABLE> {
  try {
    const r = coreRedis()
    if (r.status !== 'ready') return UNAVAILABLE
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof UNAVAILABLE>((resolve) => {
      timer = setTimeout(() => resolve(UNAVAILABLE), ACCESS_VERSION_TIMEOUT_MS)
    })
    try {
      return await Promise.race([r.get(KEYS.accessVersion), timeout])
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return UNAVAILABLE
  }
}

function needsReload(cache: Cache | null | undefined, v: string | null | typeof UNAVAILABLE): boolean {
  if (!cache) return true
  if (v === UNAVAILABLE) return Date.now() - cache.loadedAt >= ACCESS_FALLBACK_MS
  return cache.version === undefined || cache.version !== v
}

/**
 * Role dan hak aksesnya dari DB lewat cache per proses. Tiap panggilan mengecek versi di Redis
 * (`KEYS.accessVersion`, dinaikkan tiap simpan); DB cuma dibaca kalau versinya berubah.
 */
async function load(): Promise<Cache> {
  const v = await readVersion()
  const cache = g.__fmsAccess
  if (cache && !needsReload(cache, v)) return cache
  if (g.__fmsAccessLoading) return g.__fmsAccessLoading

  const loading = (async () => {
    try {
      const [map, roles] = await Promise.all([loadAccessMap(core()), loadRoles(core())])
      const fresh = { map, roles, version: v === UNAVAILABLE ? undefined : v, loadedAt: Date.now() }
      g.__fmsAccess = fresh
      return fresh
    } catch (err) {
      if (!cache) throw err
      logger.warn({ err }, 'hak akses gagal dimuat ulang, pakai cache lama')
      return cache
    } finally {
      g.__fmsAccessLoading = null
    }
  })()
  g.__fmsAccessLoading = loading
  return loading
}

/** Hak akses semua role. Id role yang tidak ada di sini = tanpa akses. */
export async function getRoleAccess(): Promise<AccessMap> {
  return (await load()).map
}

/** Semua role (nama, role dasar), urut `sort`. Cache sama dengan `getRoleAccess()`. */
export async function getRoles(): Promise<RoleInfo[]> {
  return (await load()).roles
}

/** Kunci hak akses user yang sedang login, `[]` kalau belum login. */
export async function currentKeys(): Promise<AccessKey[]> {
  const user = await currentUser()
  if (!user) return []
  const access = await getRoleAccess()
  return ACCESS_KEYS.filter((k) => canAccess(access, user.role, k))
}

/** Buang cache hak akses proses ini (dipanggil setelah simpan). */
export function invalidateRoleAccess(): void {
  g.__fmsAccess = null
}

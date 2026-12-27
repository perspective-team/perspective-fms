import 'server-only'
import { loadAccessMap, loadRoles } from '@fms/db'
import { canAccess } from '@fms/domain'
import { ACCESS_KEYS, type AccessKey, type AccessMap, KEYS, type RoleInfo } from '@fms/shared'
import { currentUser } from '@/server/auth/session'
import { needsReload, readVersion, UNAVAILABLE, type Version } from '@/server/cache-version'
import { core } from '@/server/core-db'
import { logger } from '@/server/logger'
import { coreRedis } from '@/server/redis'

type Cache = { map: AccessMap; roles: RoleInfo[]; version: string | null | undefined; loadedAt: number }

type Loading = { version: Version; result: Promise<Cache> }

const g = globalThis as unknown as {
  __fmsAccess?: Cache | null
  /** pemuatan yang sedang jalan dan versi yang memicunya */
  __fmsAccessLoading?: Loading | null
}

/**
 * Role dan hak aksesnya dari DB lewat cache per proses. Tiap panggilan mengecek versi di Redis
 * (`KEYS.accessVersion`, dinaikkan tiap simpan); DB cuma dibaca kalau versinya berubah.
 */
async function load(): Promise<Cache> {
  const v = await readVersion(coreRedis, KEYS.accessVersion)
  const cache = g.__fmsAccess
  if (cache && !needsReload(cache, v)) return cache
  // pemuatan versi lain bisa membaca DB sebelum perubahan terakhir disimpan, jadi tidak ditumpangi
  if (g.__fmsAccessLoading?.version === v) return g.__fmsAccessLoading.result

  // lewat then(): isinya baru jalan sesudah `loading` terpasang, juga kalau core() langsung melempar
  const result = Promise.resolve().then(async () => {
    try {
      const [map, roles] = await Promise.all([loadAccessMap(core()), loadRoles(core())])
      const fresh = { map, roles, version: v === UNAVAILABLE ? undefined : v, loadedAt: Date.now() }
      if (g.__fmsAccessLoading === loading) g.__fmsAccess = fresh
      return fresh
    } catch (err) {
      if (!cache) throw err
      logger.warn({ err }, 'hak akses gagal dimuat ulang, pakai cache lama')
      return cache
    } finally {
      if (g.__fmsAccessLoading === loading) g.__fmsAccessLoading = null
    }
  })
  const loading: Loading = { version: v, result }
  g.__fmsAccessLoading = loading
  return result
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

/** Buang cache hak akses proses ini, juga pemuatan yang mulai sebelum simpan (dipanggil setelah simpan). */
export function invalidateRoleAccess(): void {
  g.__fmsAccess = null
  g.__fmsAccessLoading = null
}

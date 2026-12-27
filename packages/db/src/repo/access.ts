import { ACCESS_KEYS, type AccessKey, type AccessMap, type RoleInfo } from '@fms/shared'
import type { Db, DbTx } from '../client'

const KNOWN = new Set<string>(ACCESS_KEYS)

/**
 * Hak akses semua role dari `core.role` + `core.role_access`, urut `sort`. Kunci di luar katalog diabaikan, kunci
 * urut katalog. Nama tabel tanpa `core.` (tes menutupinya dengan tabel temp), jadi cuma benar di koneksi yang
 * `search_path`-nya diawali `core`: di koneksi site yang terbaca adalah view site itu.
 */
export async function loadAccessMap(core: Db | DbTx): Promise<AccessMap> {
  const roles = await core<{ id: string; fullAccess: boolean; homeKey: string }[]>`
    SELECT id, full_access, home_key FROM role ORDER BY sort, id`
  const rows = await core<
    { roleId: string; accessKey: string }[]
  >`SELECT role_id, access_key FROM role_access`
  const out: AccessMap = {}
  for (const r of roles) {
    const keys = new Set(rows.filter((x) => x.roleId === r.id).map((x) => x.accessKey))
    out[r.id] = {
      fullAccess: r.fullAccess,
      homeKey: KNOWN.has(r.homeKey) ? (r.homeKey as AccessKey) : 'live',
      keys: ACCESS_KEYS.filter((k) => keys.has(k)),
    }
  }
  return out
}

/** Semua role, bawaan dan buatan sendiri, urut `sort`. */
export async function loadRoles(core: Db | DbTx): Promise<RoleInfo[]> {
  return core<RoleInfo[]>`SELECT id, name, base_role, is_builtin, sort FROM core.role ORDER BY sort, id`
}

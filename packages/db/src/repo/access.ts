import { ACCESS_KEYS, type AccessKey, type AccessMap, ROLES } from '@fms/shared'
import type { Db, DbTx } from '../client'

const KNOWN = new Set<string>(ACCESS_KEYS)

/**
 * Hak akses semua role dari tabel `role` + `role_access`. Kunci di luar katalog diabaikan, kunci urut katalog.
 * Role yang tidak ada di DB dapat entri kosong (tanpa menu).
 */
export async function loadAccessMap(sql: Db | DbTx): Promise<AccessMap> {
  const roles = await sql<{ id: string; fullAccess: boolean; homeKey: string }[]>`
    SELECT id, full_access, home_key FROM role`
  const rows = await sql<{ roleId: string; accessKey: string }[]>`SELECT role_id, access_key FROM role_access`
  const out = {} as AccessMap
  for (const role of ROLES) {
    const r = roles.find((x) => x.id === role)
    const keys = new Set(rows.filter((x) => x.roleId === role).map((x) => x.accessKey))
    out[role] = {
      fullAccess: r?.fullAccess ?? false,
      homeKey: r && KNOWN.has(r.homeKey) ? (r.homeKey as AccessKey) : 'live',
      keys: ACCESS_KEYS.filter((k) => keys.has(k)),
    }
  }
  return out
}

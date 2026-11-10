/** Seed tabel `role` + `role_access` dari `data/master/users.json > role_access`. */
import { type AccessKey, accessMapFromSeed, ROLE_NAMES, ROLES, type Role } from '@fms/shared'
import type { UsersFile } from '@fms/shared/master'
import type { Db } from '../client'

export type RoleSeedRow = { id: Role; name: string; sort: number; fullAccess: boolean; homeKey: AccessKey }

export function roleSeedRows(users: UsersFile): {
  roles: RoleSeedRow[]
  access: { roleId: Role; accessKey: AccessKey }[]
} {
  const map = accessMapFromSeed(users.role_access)
  const roles = ROLES.map((id, i) => ({
    id,
    name: ROLE_NAMES[id],
    sort: i + 1,
    fullAccess: map[id].fullAccess,
    homeKey: map[id].homeKey,
  }))
  const access = ROLES.flatMap((roleId) => map[roleId].keys.map((accessKey) => ({ roleId, accessKey })))
  return { roles, access }
}

export async function seedRoles(sql: Db, users: UsersFile): Promise<{ role: number; role_access: number }> {
  const { roles, access } = roleSeedRows(users)
  await sql`INSERT INTO role ${sql(roles)}`
  if (access.length > 0) await sql`INSERT INTO role_access ${sql(access)}`
  return { role: roles.length, role_access: access.length }
}

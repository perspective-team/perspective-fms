import 'server-only'
import { type AccessMap, accessMapFromSeed, type Role } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'

/** Hak akses per role dari `data/master/users.json`. */
export function roleAccess(): AccessMap {
  return accessMapFromSeed(masterFiles.users().role_access)
}

export type { Role }

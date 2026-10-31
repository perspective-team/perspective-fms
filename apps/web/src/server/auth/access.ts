import 'server-only'
import type { Role } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import type { RoleAccess } from '@/lib/nav'

/** Akses menu per role dari `data/master/users.json`. */
export function roleAccess(): RoleAccess {
  return masterFiles.users().role_access as RoleAccess
}

export type { Role }

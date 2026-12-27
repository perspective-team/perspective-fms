/** Kontrak `/api/users`. Aturan siapa boleh mengubah siapa: `userDenial` di `packages/domain/src/user-admin.ts`. */
import type { RoleId } from './domain-enums'

/** Role yang membuka semua site, disimpan di `core.account.global_role`. */
export const GLOBAL_ROLES = ['developer', 'central_admin'] as const
export type GlobalRole = (typeof GLOBAL_ROLES)[number]

export type UserDenial =
  | 'demo_actor'
  | 'not_admin'
  | 'not_visible'
  | 'self'
  | 'target_global'
  | 'target_demo'
  | 'other_site'
  | 'developer_only'
  | 'password_pending'

export type UserGrant = { siteId: string; roleId: RoleId; isActive: boolean }

export type UserAdminRow = {
  id: string
  fullName: string
  title: string | null
  isActive: boolean
  globalRole: GlobalRole | null
  isDemo: boolean
  mustChangePassword: boolean
  /** cuma site yang dikelola pemanggil */
  grants: UserGrant[]
  /** punya akses di site lain, tanpa menyebut namanya */
  otherSites: boolean
  /** alasan tiap aksi ditolak; tidak ada = boleh */
  denied: Partial<Record<'grant' | 'status' | 'reset' | 'global_role', UserDenial>>
}

/** Kontrak `GET /api/users`. */
export type UsersData = {
  me: { id: string; globalRole: GlobalRole | null; canEdit: boolean }
  sites: { id: string; name: string }[]
  /** role yang bisa diberikan per site */
  roles: { id: RoleId; name: string }[]
  users: UserAdminRow[]
}

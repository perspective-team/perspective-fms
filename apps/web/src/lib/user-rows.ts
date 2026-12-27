/** Baris tabel Pengguna: teks akses, cari, dan saring. Murni, dipakai layar dan tesnya. */
import type { GlobalRole, UserAdminRow, UsersData } from '@fms/shared'
import { matchesQuery } from '@/components/shell/search-input'
import { roleLabel } from '@/lib/access-text'
import { tr } from '@/lib/i18n'

export type UserFilter = { q: string; site: string; status: '' | 'active' | 'inactive' }
/** `name`, `status`, `access` = nilai urut kolomnya (`sortRows`) */
export type UserTableRow = {
  user: UserAdminRow
  name: string
  status: number
  access: string
  grants: { site: string; role: string; isActive: boolean }[]
}

/** `Developer, semua site` */
export const globalAccess = (role: GlobalRole) => tr('{0}, semua site', roleLabel(role))

/** Akun dengan role global cocok dengan semua site. Akses nonaktif ikut, supaya bisa dicari lalu diaktifkan lagi. */
export function userRows({ users, roles }: UsersData, f: UserFilter): UserTableRow[] {
  const roleName = new Map(roles.map((r) => [r.id, r.name]))
  return users
    .filter(
      (u) =>
        matchesQuery(f.q, u.fullName, u.id, u.title) &&
        (!f.status || u.isActive === (f.status === 'active')) &&
        (!f.site || u.globalRole !== null || u.grants.some((g) => g.siteId === f.site)),
    )
    .map((user) => {
      const grants = user.grants.map((g) => ({
        site: g.siteId.toUpperCase(),
        role: roleLabel(g.roleId, roleName.get(g.roleId)),
        isActive: g.isActive,
      }))
      const access = user.globalRole
        ? globalAccess(user.globalRole)
        : grants.map((g) => `${g.site}: ${g.role}`).join(' ')
      return { user, name: user.fullName, status: user.isActive ? 0 : 1, access, grants }
    })
}

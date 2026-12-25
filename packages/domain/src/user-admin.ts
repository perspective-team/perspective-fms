/** Aturan siapa boleh mengubah akun siapa (murni, tanpa IO). Dipakai server saat menulis dan saat mengisi `denied`. */
import type { GlobalRole, UserDenial } from '@fms/shared'

export type { GlobalRole, UserDenial }

export type UserActor = {
  id: string
  globalRole: GlobalRole | null
  isDemo: boolean
  /** site aktif tempat akun ini punya akses aktif dengan role `admin`. Role buatan sendiri tidak dihitung */
  adminSites: readonly string[]
}
export type UserTarget = {
  id: string
  globalRole: GlobalRole | null
  isDemo: boolean
  /** masih memakai password sementara, yang diketahui admin pembuatnya */
  mustChangePassword: boolean
  /** semua baris akses, termasuk yang nonaktif */
  grants: readonly { siteId: string; isActive: boolean }[]
}
export type UserAction =
  | { kind: 'create'; siteIds: readonly string[]; globalRole: GlobalRole | null }
  /** `isActive` kosong = tidak diubah, atau aktif untuk site yang belum punya baris */
  | { kind: 'grant'; siteId: string; isActive?: boolean }
  | { kind: 'status' }
  | { kind: 'reset' }
  | { kind: 'global_role'; value: GlobalRole | null }

/** Alasan pertama yang cocok, atau null kalau boleh. `target` null = akun baru, atau akun yang tidak ada. */
export function userDenial(
  actor: UserActor,
  target: UserTarget | null,
  action: UserAction,
): UserDenial | null {
  if (actor.isDemo) return 'demo_actor'
  if (!actor.globalRole && actor.adminSites.length === 0) return 'not_admin'

  if (!target && action.kind !== 'create') return 'not_visible'
  if (!actor.globalRole) {
    const manages = (siteId: string) => actor.adminSites.includes(siteId)
    // akun yang membuka semua site tidak ada di daftarnya, jadi panggilan langsung pun tidak membocorkannya
    if (target && (target.globalRole || !target.grants.some((g) => manages(g.siteId)))) return 'not_visible'
    if (action.kind === 'grant' && !manages(action.siteId)) return 'not_visible'
    if (action.kind === 'create' && !action.siteIds.every(manages)) return 'not_visible'
  }

  const isDeveloper = actor.globalRole === 'developer'
  if (!isDeveloper && (action.kind === 'global_role' || (action.kind === 'create' && action.globalRole)))
    return 'developer_only'
  if (!target) return null
  if (actor.id === target.id) return 'self'
  if (target.globalRole && (action.kind === 'grant' || !isDeveloper)) return 'target_global'
  if (
    !actor.globalRole &&
    (action.kind === 'status' || action.kind === 'reset') &&
    target.grants.some((g) => !actor.adminSites.includes(g.siteId))
  )
    return 'other_site'
  if (target.isDemo && (action.kind === 'reset' || action.kind === 'global_role')) return 'target_demo'
  if (target.mustChangePassword && opensMore(target, action)) return 'password_pending'
  return null
}

/** Admin yang membuat akun tahu password sementaranya: site tambahan ikut terbuka untuk admin itu, bukan cuma orangnya. */
function opensMore(target: UserTarget, action: UserAction): boolean {
  // developer ke admin pusat mengurangi akses
  if (action.kind === 'global_role')
    return action.value === 'developer' || (action.value !== null && !target.globalRole)
  if (action.kind !== 'grant') return false
  const row = target.grants.find((g) => g.siteId === action.siteId)
  const opens = !row?.isActive && (action.isActive ?? !row)
  return opens && target.grants.some((g) => g.siteId !== action.siteId)
}

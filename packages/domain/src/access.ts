/**
 * Aturan hak akses (murni, tanpa IO): cek akses, halaman awal, diff, dan validasi simpan.
 * Katalog kunci di `packages/shared/src/access.ts`.
 */
import {
  ACCESS_KEYS,
  type AccessIssue,
  type AccessKey,
  type AccessMap,
  type AccessRoleInput,
  accessLockedFor,
  type BuiltinRole,
  type RoleChange,
  type RoleId,
} from '@fms/shared'

const ORDER = new Map<AccessKey, number>(ACCESS_KEYS.map((k, i) => [k, i]))

function byCatalog(keys: Iterable<AccessKey>): AccessKey[] {
  return [...new Set(keys)].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0))
}

/** Kunci terkunci ke role lain selalu false; selain itu full access atau kunci tercantum. */
export function canAccess(map: AccessMap, role: RoleId, key: AccessKey): boolean {
  if (accessLockedFor(key, role)) return false
  const entry = map[role]
  if (!entry) return false
  return entry.fullAccess || entry.keys.includes(key)
}

/** Semua kunci yang boleh dibuka role, urut katalog. */
export function accessKeysOf(map: AccessMap, role: RoleId): AccessKey[] {
  return ACCESS_KEYS.filter((k) => canAccess(map, role, k))
}

/**
 * Halaman awal setelah kunci berubah: `current` kalau masih dicentang dan punya halaman,
 * selain itu kunci pertama urut katalog yang punya halaman. Tidak ada: null.
 */
export function nextHomeKey(
  keys: readonly AccessKey[],
  current: AccessKey,
  pageKeys: readonly AccessKey[],
): AccessKey | null {
  const pages = byCatalog(keys).filter((k) => pageKeys.includes(k))
  if (pages.includes(current)) return current
  return pages[0] ?? null
}

/** Perubahan per role dibanding map sekarang (urut input, role tanpa perubahan tidak ikut). */
export function diffAccess(current: AccessMap, roles: readonly AccessRoleInput[]): RoleChange[] {
  const out: RoleChange[] = []
  for (const input of roles) {
    const before = current[input.id] ?? { fullAccess: false, homeKey: input.homeKey, keys: [] }
    const next = byCatalog(input.keys)
    const added = next.filter((k) => !before.keys.includes(k))
    const removed = byCatalog(before.keys).filter((k) => !next.includes(k))
    if (added.length === 0 && removed.length === 0 && before.homeKey === input.homeKey) continue
    out.push({ roleId: input.id, added, removed, homeFrom: before.homeKey, homeTo: input.homeKey })
  }
  return out
}

export type AccessSaveResult = { ok: true; changes: RoleChange[] } | { ok: false; issues: AccessIssue[] }

export function validateAccessSave(
  current: AccessMap,
  roles: readonly AccessRoleInput[],
  pageKeys: readonly AccessKey[],
): AccessSaveResult {
  const issues: AccessIssue[] = []
  const count = new Map<RoleId, number>()
  for (const r of roles) count.set(r.id, (count.get(r.id) ?? 0) + 1)
  const reported = new Set<RoleId>()
  for (const r of roles) {
    if (reported.has(r.id)) continue
    reported.add(r.id)
    if ((count.get(r.id) ?? 0) > 1) {
      issues.push({ roleId: r.id, code: 'duplicate_role' })
      continue
    }
    // hasOwn: id dari klien, `constructor` bukan role
    if (!Object.hasOwn(current, r.id)) {
      issues.push({ roleId: r.id, code: 'unknown_role' })
      continue
    }
    if (current[r.id]?.fullAccess) {
      issues.push({ roleId: r.id, code: 'full_access_role' })
      continue
    }
    const keys = byCatalog(r.keys)
    const locked = keys.find((k) => accessLockedFor(k, r.id))
    if (locked) {
      issues.push({ roleId: r.id, code: 'locked_key', key: locked })
      continue
    }
    const pages = keys.filter((k) => pageKeys.includes(k))
    if (pages.length === 0) {
      issues.push({ roleId: r.id, code: 'no_menu' })
      continue
    }
    if (!pages.includes(r.homeKey)) issues.push({ roleId: r.id, code: 'home_not_checked' })
  }
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, changes: diffAccess(current, roles) }
}

/** Role berlaku di semua site, jadi admin satu site cuma boleh melihat menu per role, bukan mengubahnya. */
export function canManageRoles(role: RoleId): boolean {
  return role === 'central_admin' || role === 'developer'
}

/** Role yang melihat semua alert (bukan cuma alert yang ditujukan ke role-nya). Role buatan sendiri memakai role dasarnya. */
export function seesAllAlerts(baseRole: BuiltinRole): boolean {
  return (
    baseRole === 'admin' || baseRole === 'central_admin' || baseRole === 'developer' || baseRole === 'owner'
  )
}

/** Role yang cuma melihat: semua request yang mengubah data ditolak server, apa pun menu yang dicentang. */
export function isReadOnlyRole(role: RoleId): boolean {
  return role === 'owner'
}

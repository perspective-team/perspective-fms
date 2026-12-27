/**
 * Draft layar Hak akses (murni, tanpa IO). Perubahan ditampung per role di atas data server;
 * versi dasar draft dicatat saat edit pertama supaya simpan bentrok tetap ditolak server (409)
 * walau data di belakang layar sudah dimuat ulang.
 */
import { diffAccess, nextHomeKey } from '@fms/domain'
import {
  ACCESS_KEYS,
  type AccessData,
  type AccessKey,
  type AccessMap,
  type AccessRoleInput,
  accessLockedFor,
  type RoleChange,
  type RoleId,
} from '@fms/shared'
import { PAGE_KEYS } from '@/lib/nav'

export type RoleDraft = { keys: AccessKey[]; homeKey: AccessKey; homeAuto: boolean }
export type Draft = { baseVersion: number | null; roles: Partial<Record<RoleId, RoleDraft>> }
export const EMPTY_DRAFT: Draft = { baseVersion: null, roles: {} }

type Effective = { fullAccess: boolean; keys: AccessKey[]; homeKey: AccessKey; homeAuto: boolean }

const ORDER = new Map<AccessKey, number>(ACCESS_KEYS.map((k, i) => [k, i]))

function sorted(keys: Iterable<AccessKey>): AccessKey[] {
  return [...new Set(keys)].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0))
}

function serverRole(d: AccessData, role: RoleId): Effective {
  const r = d.roles.find((x) => x.id === role)
  if (!r) return { fullAccess: false, keys: [], homeKey: 'live', homeAuto: false }
  return { fullAccess: r.fullAccess, keys: sorted(r.keys), homeKey: r.homeKey, homeAuto: false }
}

export function mapFromData(d: AccessData): AccessMap {
  const out: AccessMap = {}
  for (const r of d.roles) out[r.id] = { fullAccess: r.fullAccess, homeKey: r.homeKey, keys: sorted(r.keys) }
  return out
}

export function effectiveRole(d: AccessData, draft: Draft, role: RoleId): Effective {
  const s = serverRole(d, role)
  const rd = s.fullAccess ? undefined : draft.roles[role]
  return rd ? { fullAccess: false, ...rd } : s
}

function sameKeys(a: readonly AccessKey[], b: readonly AccessKey[]): boolean {
  return a.length === b.length && a.every((k) => b.includes(k))
}

function sameAsServer(d: AccessData, role: RoleId, rd: RoleDraft): boolean {
  const s = serverRole(d, role)
  return s.fullAccess || (sameKeys(rd.keys, s.keys) && rd.homeKey === s.homeKey)
}

/** Pasang draft role; role yang sama dengan server dibuang, draft kosong kembali ke `EMPTY_DRAFT`. */
function commit(d: AccessData, draft: Draft, role: RoleId, next: RoleDraft): Draft {
  const roles = { ...draft.roles }
  if (sameAsServer(d, role, next)) delete roles[role]
  else roles[role] = next
  if (Object.keys(roles).length === 0) return EMPTY_DRAFT
  return { baseVersion: draft.baseVersion ?? d.version, roles }
}

/**
 * Setelah data server dimuat ulang: buang draft role yang kini sama dengan server atau sudah dihapus. Kalau semua
 * habis, versi dasar lama ikut hilang supaya simpan berikutnya tidak kena 409 palsu.
 */
export function pruneDraft(d: AccessData, draft: Draft): Draft {
  const roles = { ...draft.roles }
  for (const [role, rd] of Object.entries(roles)) {
    if (!rd || !d.roles.some((r) => r.id === role) || sameAsServer(d, role, rd)) delete roles[role]
  }
  if (Object.keys(roles).length === Object.keys(draft.roles).length) return draft
  if (Object.keys(roles).length === 0) return EMPTY_DRAFT
  return { ...draft, roles }
}

function editable(d: AccessData, role: RoleId, key?: AccessKey): boolean {
  if (serverRole(d, role).fullAccess) return false
  if (!key) return true
  return !accessLockedFor(key, role)
}

export function toggleKey(d: AccessData, draft: Draft, role: RoleId, key: AccessKey): Draft {
  if (!editable(d, role, key)) return draft
  const s = serverRole(d, role)
  const cur = effectiveRole(d, draft, role)
  const removing = cur.keys.includes(key)
  const keys = sorted(removing ? cur.keys.filter((k) => k !== key) : [...cur.keys, key])
  let homeKey = cur.homeKey
  let homeAuto = cur.homeAuto
  if (removing && key === cur.homeKey) {
    const next = nextHomeKey(keys, cur.homeKey, PAGE_KEYS)
    if (next) {
      homeKey = next
      homeAuto = true
    }
  } else if (!removing && cur.homeAuto && key === s.homeKey) {
    homeKey = s.homeKey
    homeAuto = false
  }
  return commit(d, draft, role, { keys, homeKey, homeAuto })
}

export function setHome(d: AccessData, draft: Draft, role: RoleId, key: AccessKey): Draft {
  if (!editable(d, role)) return draft
  const cur = effectiveRole(d, draft, role)
  return commit(d, draft, role, { keys: cur.keys, homeKey: key, homeAuto: false })
}

/** `'<role>:<key>'` untuk sel yang berubah dan `'<role>:home'` untuk halaman awal yang berubah. */
export function changedCells(d: AccessData, draft: Draft): Set<string> {
  const out = new Set<string>()
  for (const { id: role } of d.roles) {
    const rd = draft.roles[role]
    if (!rd) continue
    const s = serverRole(d, role)
    for (const k of ACCESS_KEYS) if (s.keys.includes(k) !== rd.keys.includes(k)) out.add(`${role}:${k}`)
    if (rd.homeKey !== s.homeKey) out.add(`${role}:home`)
  }
  return out
}

export function draftPayload(d: AccessData, draft: Draft): { version: number; roles: AccessRoleInput[] } {
  const roles: AccessRoleInput[] = []
  for (const { id: role } of d.roles) {
    const rd = draft.roles[role]
    if (rd) roles.push({ id: role, keys: rd.keys, homeKey: rd.homeKey })
  }
  return { version: draft.baseVersion ?? d.version, roles }
}

/** Ringkasan untuk dialog simpan: perubahan per role plus tanda halaman awal pindah otomatis. */
export function draftChanges(d: AccessData, draft: Draft): (RoleChange & { homeAuto: boolean })[] {
  return diffAccess(mapFromData(d), draftPayload(d, draft).roles).map((c) => ({
    ...c,
    roleName: d.roles.find((r) => r.id === c.roleId)?.name,
    homeAuto: draft.roles[c.roleId]?.homeAuto ?? false,
  }))
}

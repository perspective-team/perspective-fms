/** Teks perubahan dan masalah hak akses. Dipakai pesan server (API) dan layar Hak akses. */
import { fmtList } from '@fms/domain'
import {
  ACCESS_CATALOG,
  type AccessHistoryItem,
  type AccessIssue,
  type AccessKey,
  accessLockedTo,
  type RoleChange,
  type RoleEdit,
  type RoleId,
} from '@fms/shared'
import { tr } from '@/lib/i18n'
import { ROLE_LABEL } from '@/lib/nav'

const LABELS = new Map(ACCESS_CATALOG.map((c) => [c.key, c.label]))

export function keyLabel(key: AccessKey): string {
  return tr(LABELS.get(key) ?? key)
}

/** Role bawaan: nama terjemahan. Role buatan sendiri: `name`, atau id kalau namanya tidak ada. */
export function roleLabel(role: RoleId, name?: string): string {
  return ROLE_LABEL[role] ?? name ?? role
}

/** Role yang boleh memegang menu terkunci: `Admin, Admin pusat, dan Developer`. */
export function lockedRoles(key: AccessKey): string {
  return fmtList((accessLockedTo(key) ?? []).map((r) => roleLabel(r)))
}

/** `Safety: tambah Fuel, hapus Kamera; halaman awal jadi Safety` */
export function changeText(c: RoleChange & { homeAuto?: boolean }): string {
  const parts: string[] = []
  if (c.added.length > 0) parts.push(tr('tambah {0}', fmtList(c.added.map(keyLabel))))
  if (c.removed.length > 0) parts.push(tr('hapus {0}', fmtList(c.removed.map(keyLabel))))
  let body = parts.join(', ')
  if (c.homeFrom !== c.homeTo) {
    const home = c.homeAuto
      ? tr('halaman awal pindah otomatis ke {0}', keyLabel(c.homeTo))
      : tr('halaman awal jadi {0}', keyLabel(c.homeTo))
    body = body ? `${body}; ${home}` : home
  }
  return `${roleLabel(c.roleId, c.roleName)}: ${body}`
}

function roleEditLines(e: RoleEdit): string[] {
  const lines: string[] = []
  if (e.name !== e.previousName) lines.push(tr('Role {0} ganti nama jadi {1}', e.previousName, e.name))
  if (e.baseRole !== e.previousBaseRole)
    lines.push(
      tr('Role dasar {0}: dari {1} jadi {2}', e.name, roleLabel(e.previousBaseRole), roleLabel(e.baseRole)),
    )
  return lines
}

/** Baris riwayat: satu kalimat untuk aksi role (ubah role: satu per isian), satu per role untuk perubahan menu. */
export function historyLines(
  h: Pick<AccessHistoryItem, 'action' | 'roleName' | 'roleEdit' | 'changes'>,
): string[] {
  switch (h.action) {
    case 'role_create':
      return [tr('Role {0} dibuat', h.roleName ?? '')]
    case 'role_update':
      return h.roleEdit
        ? roleEditLines(h.roleEdit)
        : [tr('Role {0} diubah nama atau role dasarnya', h.roleName ?? '')]
    case 'role_delete':
      return [tr('Role {0} dihapus', h.roleName ?? '')]
    case 'access_update':
      return h.changes.map(changeText)
  }
}

export function issueText(i: AccessIssue, roleName?: string): string {
  const role = roleLabel(i.roleId, roleName)
  switch (i.code) {
    case 'no_menu':
      return tr('{0}: pilih minimal satu menu.', role)
    case 'home_not_checked':
      return tr('{0}: halaman awal harus menu yang dicentang.', role)
    case 'locked_key':
      return i.key ? tr('{0}: menu {1} khusus {2}.', role, keyLabel(i.key), lockedRoles(i.key)) : role
    case 'full_access_role':
      return tr('{0} selalu punya semua akses dan tidak bisa diubah.', role)
    case 'duplicate_role':
      return tr('{0} dikirim dua kali. Muat ulang lalu coba lagi.', role)
    case 'unknown_role':
      return tr('Role {0} sudah tidak ada. Muat ulang lalu coba lagi.', role)
  }
}

/** Alasan admin site cuma bisa melihat Hak akses. Dipakai di halaman dan di penolakan API. */
export function manageRolesNotice(): string {
  return tr('Hanya Admin pusat dan Developer yang bisa mengubah menu per role, karena berlaku di semua site.')
}

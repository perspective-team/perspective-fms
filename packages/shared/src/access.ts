/**
 * Katalog hak akses: satu sumber kunci menu, grup rail, label, deskripsi, dan kunci terkunci.
 * Aturan (cek akses, halaman awal, validasi simpan) ada di `packages/domain/src/access.ts`.
 * Lihat docs/superpowers/specs/2026-11-07-hak-akses-developer-design.md.
 */
import { z } from 'zod'
import { BUILTIN_ROLES, type BuiltinRole, type RoleId } from './domain-enums'

export const ACCESS_GROUPS = ['monitoring', 'controlling', 'reporting', 'system'] as const
export type AccessGroup = (typeof ACCESS_GROUPS)[number]

export const ACCESS_KEYS = [
  'live',
  'units',
  'overview',
  'alerts',
  'attendance',
  'operators',
  'cameras',
  'dispatch',
  'p2h',
  'chat',
  'geofences',
  'site_editor',
  'maintenance',
  'cutover',
  'performance',
  'production',
  'fuel',
  'safety',
  'playback',
  'reports',
  'master',
  'settings',
  'shifts',
  'access',
  'activity',
] as const
export type AccessKey = (typeof ACCESS_KEYS)[number]

export type AccessCatalogItem = {
  key: AccessKey
  group: AccessGroup
  /** label menu (Bahasa Indonesia, diterjemahkan lewat kamus EN di web) */
  label: string
  description: string
  /** kunci yang cuma boleh dimiliki role tertentu, tidak bisa diberikan ke role lain */
  lockedTo: readonly BuiltinRole[] | null
}

export const ACCESS_CATALOG: readonly AccessCatalogItem[] = [
  {
    key: 'live',
    group: 'monitoring',
    label: 'Site Monitor',
    description: 'Posisi dan status semua unit secara langsung',
    lockedTo: null,
  },
  {
    key: 'units',
    group: 'monitoring',
    label: 'Unit',
    description: 'Daftar semua unit, kondisi live, dan detail per unit',
    lockedTo: null,
  },
  {
    key: 'overview',
    group: 'monitoring',
    label: 'Ringkasan',
    description: 'KPI shift berjalan: produksi, ketersediaan alat, dan fuel',
    lockedTo: null,
  },
  {
    key: 'alerts',
    group: 'monitoring',
    label: 'Fleet Update',
    description: 'Daftar alert, terima, tugaskan, dan selesaikan',
    lockedTo: null,
  },
  {
    key: 'attendance',
    group: 'monitoring',
    label: 'Kehadiran',
    description: 'Hadir, terlambat, dan belum hadir operator per shift',
    lockedTo: null,
  },
  {
    key: 'operators',
    group: 'monitoring',
    label: 'Operator',
    description: 'Foto, nama, dan NIK setiap operator',
    lockedTo: null,
  },
  {
    key: 'cameras',
    group: 'monitoring',
    label: 'Kamera',
    description: 'CCTV tambang dan dashcam unit',
    lockedTo: null,
  },
  {
    key: 'dispatch',
    group: 'controlling',
    label: 'Dispatch',
    description: 'Papan dispatch, perintah ke unit, dan saran dispatch',
    lockedTo: null,
  },
  {
    key: 'p2h',
    group: 'controlling',
    label: 'Approval P2H',
    description: 'Setujui atau tolak P2H operator sebelum unit jalan',
    lockedTo: null,
  },
  {
    key: 'chat',
    group: 'controlling',
    label: 'Komunikasi',
    description: 'Pesan ke operator dan broadcast',
    lockedTo: null,
  },
  {
    key: 'geofences',
    group: 'controlling',
    label: 'Site Editor',
    description: 'Lihat peta site, geofence, jalan, dan rambu',
    lockedTo: null,
  },
  {
    // satu menu dengan `geofences` (`menuKeyOf` di web): tampilan Editor view
    key: 'site_editor',
    group: 'controlling',
    label: 'Site Editor (Editor view)',
    description: 'Ubah geofence, jalan, STA, rambu, dan rute',
    lockedTo: null,
  },
  {
    key: 'maintenance',
    group: 'controlling',
    label: 'Breakdown',
    description: 'Papan breakdown dan perbaikan unit',
    lockedTo: null,
  },
  {
    key: 'cutover',
    group: 'controlling',
    label: 'Koreksi & tutup shift',
    description: 'Betulkan data satu shift lalu tutup shift',
    lockedTo: null,
  },
  {
    key: 'performance',
    group: 'reporting',
    label: 'Performance',
    description: 'Plan vs aktual, pencapaian per jam, dan pareto kendala',
    lockedTo: null,
  },
  {
    key: 'production',
    group: 'reporting',
    label: 'Produksi & Ritase',
    description: 'Produksi, ritase, dan cycle time',
    lockedTo: null,
  },
  {
    key: 'fuel',
    group: 'reporting',
    label: 'Fuel',
    description: 'Pemakaian fuel, isi fuel, dan anomali',
    lockedTo: null,
  },
  {
    key: 'safety',
    group: 'reporting',
    label: 'Safety',
    description: 'Overspeed dan pembinaan operator',
    lockedTo: null,
  },
  {
    key: 'playback',
    group: 'reporting',
    label: 'Playback',
    description: 'Putar ulang jejak unit',
    lockedTo: null,
  },
  {
    key: 'reports',
    group: 'reporting',
    label: 'Laporan',
    description: 'Laporan harian dan export Excel',
    lockedTo: null,
  },
  {
    key: 'master',
    group: 'system',
    label: 'Master Data',
    description: 'Unit, operator, geofence, dan kode delay',
    lockedTo: null,
  },
  {
    key: 'settings',
    group: 'system',
    label: 'Pengaturan',
    description: 'Aturan site dan target produksi',
    lockedTo: null,
  },
  {
    key: 'shifts',
    group: 'system',
    label: 'Jam shift',
    description: 'Jam mulai shift dan ISHOMA',
    lockedTo: null,
  },
  {
    key: 'access',
    group: 'system',
    label: 'Hak akses',
    description: 'Menu yang boleh dibuka tiap role',
    lockedTo: ['admin', 'central_admin', 'developer'],
  },
  {
    key: 'activity',
    group: 'system',
    label: 'Log aktivitas',
    description: 'Siapa masuk, kapan, dari mana, dan perubahan data',
    // berisi IP dan riwayat login semua orang: cuma developer
    lockedTo: ['developer'],
  },
]

const LOCKED = new Map(ACCESS_CATALOG.map((c) => [c.key, c.lockedTo]))

export function accessLockedTo(key: AccessKey): readonly BuiltinRole[] | null {
  return LOCKED.get(key) ?? null
}

/** true kalau kunci terkunci dan role ini tidak termasuk yang boleh memilikinya. */
export function accessLockedFor(key: AccessKey, role: RoleId): boolean {
  const to = LOCKED.get(key)
  return !!to && !(to as readonly RoleId[]).includes(role)
}

/** Nama role (kolom `role.name`, diterjemahkan lewat kamus EN di web). */
export const ROLE_NAMES: Record<BuiltinRole, string> = {
  dispatcher: 'Dispatcher',
  safety: 'Safety',
  manager: 'Manajemen',
  maintenance: 'Maintenance',
  admin: 'Admin',
  central_admin: 'Admin pusat',
  developer: 'Developer',
  owner: 'Owner',
}

/** Role bawaan yang boleh jadi dasar role buatan sendiri. Sama dengan CHECK `role_base_role_check` di core. */
/** Urutan semua pilihan role: wewenang paling tinggi dulu. */
export const ROLE_RANK: readonly BuiltinRole[] = [
  'developer',
  'central_admin',
  'admin',
  'owner',
  'manager',
  'dispatcher',
  'safety',
  'maintenance',
]
export const CUSTOM_BASE_ROLES = ['manager', 'dispatcher', 'safety', 'maintenance'] as const
export type CustomBaseRole = (typeof CUSTOM_BASE_ROLES)[number]

export type RoleAccessEntry = { fullAccess: boolean; homeKey: AccessKey; keys: readonly AccessKey[] }
/** Kunci = id role. Role yang tidak ada di sini (dihapus, cache lama) berarti tanpa akses. */
export type AccessMap = Record<RoleId, RoleAccessEntry>
/** Baris `core.role`. `baseRole` menentukan alert yang diterima. */
export type RoleInfo = { id: RoleId; name: string; baseRole: BuiltinRole; isBuiltin: boolean; sort: number }

/** Bentuk `users.json > role_access`: `{ home, keys }` atau `{ full_access: true, home }`. */
export const roleAccessSeedEntrySchema = z.union([
  z.object({ full_access: z.literal(true), home: z.enum(ACCESS_KEYS) }),
  z.object({ home: z.enum(ACCESS_KEYS), keys: z.array(z.enum(ACCESS_KEYS)).min(1) }),
])
export type RoleAccessSeedEntry = z.infer<typeof roleAccessSeedEntrySchema>

export const roleAccessFileSchema = z.record(z.enum(BUILTIN_ROLES), roleAccessSeedEntrySchema)

export function accessMapFromSeed(
  file: Record<BuiltinRole, RoleAccessSeedEntry>,
): Record<BuiltinRole, RoleAccessEntry> {
  const out = {} as Record<BuiltinRole, RoleAccessEntry>
  for (const role of BUILTIN_ROLES) {
    const e = file[role]
    out[role] =
      'full_access' in e
        ? { fullAccess: true, homeKey: e.home, keys: [] }
        : { fullAccess: false, homeKey: e.home, keys: [...e.keys] }
  }
  return out
}

export type AccessRoleInput = { id: RoleId; keys: readonly AccessKey[]; homeKey: AccessKey }

export type RoleChange = {
  roleId: RoleId
  /** nama role buatan sendiri saat diubah, supaya riwayat tetap terbaca sesudah role dihapus */
  roleName?: string
  added: AccessKey[]
  removed: AccessKey[]
  homeFrom: AccessKey
  homeTo: AccessKey
}

export type AccessIssueCode =
  | 'no_menu'
  | 'home_not_checked'
  | 'locked_key'
  | 'full_access_role'
  | 'duplicate_role'
  | 'unknown_role'
export type AccessIssue = { roleId: RoleId; code: AccessIssueCode; key?: AccessKey }

/** Kontrak `GET /api/access`. */
export type AccessRoleData = {
  id: RoleId
  name: string
  baseRole: BuiltinRole
  isBuiltin: boolean
  fullAccess: boolean
  homeKey: AccessKey
  /** akun aktif dengan akses aktif di site ini */
  userCount: number
  keys: AccessKey[]
}
export type AccessData = {
  roles: AccessRoleData[]
  catalog: AccessCatalogItem[]
  version: number
  updatedAt: string | null
  updatedBy: string | null
  canEdit: boolean
}
/** Aksi `core.audit_log` yang menaikkan versi hak akses. */
export const ACCESS_ACTIONS = ['access_update', 'role_create', 'role_update', 'role_delete'] as const
export type AccessAction = (typeof ACCESS_ACTIONS)[number]
/** Isi audit `role_update`: nilai baru dan nilai sebelumnya. */
export type RoleEdit = {
  name: string
  baseRole: CustomBaseRole
  previousName: string
  previousBaseRole: CustomBaseRole
}
export type AccessHistoryItem = {
  id: number
  at: string
  by: string | null
  action: AccessAction
  /** diisi untuk aksi `role_*`: nama role saat itu */
  roleName: string | null
  /** cuma `role_update`; null untuk catatan lama yang tidak menyimpan nilai sebelumnya */
  roleEdit: RoleEdit | null
  changes: RoleChange[]
}

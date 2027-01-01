/**
 * Log aktivitas (Pengaturan > Log aktivitas): jenis baris, label aksi, dan ringkasan browser.
 * Dipakai halaman (klien) dan export Excel (server), jadi tanpa IO.
 */
import { ROLE_NAMES, type RoleChange } from '@fms/shared'
import { localized, tr } from '@/lib/i18n'

/** Jenis baris: dari `audit_log` (login, logout, login gagal, perubahan data) dan `operator_session` (tablet). */
export const ACTIVITY_KINDS = [
  'login',
  'logout',
  'login_failed',
  'change',
  'tablet_in',
  'tablet_out',
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

/** Filter jenis di halaman. */
export const ACTIVITY_FILTERS = ['all', 'auth', 'failed', 'change', 'tablet'] as const
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number]

export const FILTER_KINDS: Record<ActivityFilter, readonly ActivityKind[]> = {
  all: ACTIVITY_KINDS,
  auth: ['login', 'logout'],
  failed: ['login_failed'],
  change: ['change'],
  tablet: ['tablet_in', 'tablet_out'],
}

export type ActivityActor = { id: string; name: string | null; role: string | null }

export type ActivityItem = {
  id: string
  at: string
  kind: ActivityKind
  actor: ActivityActor | null
  action: string
  entity: string | null
  entityId: string | null
  ip: string | null
  ua: string | null
  data: Record<string, unknown>
}

export type ActivitySummary = {
  logins: number
  failed: number
  users: number
  changes: number
  tablet: number
}

/** `role` null = akun tanpa akses ke site ini. */
export type ActivityUser = { id: string; name: string; role: string | null }

/** Kontrak `GET /api/activity`. */
export type ActivityData = {
  periodLabel: string
  items: ActivityItem[]
  total: number
  summary: ActivitySummary
  users: ActivityUser[]
}

export const KIND_LABEL: Record<ActivityKind, string> = localized({
  login: 'Masuk',
  logout: 'Keluar',
  login_failed: 'Login gagal',
  change: 'Ubah data',
  tablet_in: 'Masuk tablet',
  tablet_out: 'Keluar tablet',
})

export const FILTER_LABEL: Record<ActivityFilter, string> = localized({
  all: 'Semua',
  auth: 'Masuk & keluar',
  failed: 'Login gagal',
  change: 'Perubahan data',
  tablet: 'Tablet operator',
})

/** Aksi yang ditulis ke `audit_log` oleh modul server. Aksi baru tanpa label tampil apa adanya. */
const ACTION_LABEL: Record<string, string> = localized({
  login: 'Masuk ke control room',
  logout: 'Keluar dari control room',
  login_failed: 'Percobaan masuk gagal',
  tablet_login: 'Operator masuk unit',
  tablet_logout: 'Operator keluar unit',
  access_update: 'Ubah hak akses',
  breakdown_replace: 'Ganti unit breakdown',
  'basemap.upload': 'Upload peta dasar',
  'basemap.activate': 'Pakai peta dasar',
  'basemap.deactivate': 'Kembali ke peta bawaan',
  'basemap.delete': 'Hapus peta dasar',
  'breakdown.eta': 'Ubah perkiraan selesai breakdown',
  'breakdown.hm': 'Ubah HM breakdown',
  cutover_cycle_add: 'Tambah ritase',
  cutover_cycle_edit: 'Ubah ritase',
  cutover_cycle_void: 'Jangan hitung',
  cutover_cycle_accept: 'Hitung ritase',
  cutover_fuel: 'Ubah fuel shift',
  cutover_session_hm: 'Ubah HM sesi operator',
  cutover_status: 'Ubah riwayat status unit',
  cutover_close: 'Tutup shift',
  cutover_reopen: 'Buka lagi shift',
  delay_code_create: 'Tambah kode delay',
  delay_code_update: 'Ubah kode delay',
  delay_code_delete: 'Hapus kode delay',
  demo_reset: 'Reset demo',
  fleet_create: 'Tambah fleet',
  fleet_update: 'Ubah fleet',
  fleet_delete: 'Hapus fleet',
  fleet_loader_replace: 'Ganti excavator fleet',
  fleet_loader_return: 'Kembalikan excavator fleet',
  geofence_create: 'Tambah geofence',
  geofence_update: 'Ubah geofence',
  geofence_delete: 'Hapus geofence',
  geofence_destination_rebuild: 'Hitung ulang tujuan geofence',
  material_create: 'Tambah material',
  material_update: 'Ubah material',
  material_delete: 'Hapus material',
  'overlay.create': 'Tambah desain pit',
  'overlay.show': 'Tampilkan desain pit',
  'overlay.hide': 'Sembunyikan desain pit',
  'overlay.delete': 'Hapus desain pit',
  p2h_approve: 'Setujui P2H',
  p2h_reject: 'Tolak P2H',
  operator_create: 'Tambah operator',
  operator_update: 'Ubah operator',
  operator_delete: 'Hapus operator',
  operator_photo_update: 'Ganti foto operator',
  operator_photo_delete: 'Hapus foto operator',
  operator_profile_update: 'Ubah profil operator',
  quick_login_update: 'Ubah saklar Masuk cepat',
  fleet_limit_update: 'Ubah batas hauler per fleet',
  quick_message_create: 'Tambah pesan cepat',
  quick_message_update: 'Ubah pesan cepat',
  quick_message_delete: 'Hapus pesan cepat',
  role_create: 'Tambah role',
  role_update: 'Ubah role',
  role_delete: 'Hapus role',
  road_create: 'Tambah jalan',
  road_update: 'Ubah jalan',
  road_delete: 'Hapus jalan',
  road_dxf_import: 'Import jalan dari DXF',
  road_sign_create: 'Tambah rambu',
  road_sign_update: 'Ubah rambu',
  road_sign_delete: 'Hapus rambu',
  road_sta_create: 'Tambah STA',
  road_sta_update: 'Ubah STA',
  road_sta_delete: 'Hapus STA',
  route_create: 'Tambah rute',
  route_delete: 'Hapus rute',
  settings_update: 'Ubah pengaturan',
  shift_schedule_update: 'Ubah jam shift',
  shift_schedule_cancel: 'Batalkan perubahan jam shift',
  site_profile_switch: 'Ganti profil site',
  unit_assign: 'Kirim penugasan unit',
  unit_assign_cancel: 'Batalkan penugasan unit',
  unit_status_set: 'Ubah status unit dari control room',
  unit_operator_set: 'Pilih operator unit dari control room',
  unit_hm_set: 'Ubah HM unit',
  unit_create: 'Tambah unit',
  unit_update: 'Ubah unit',
  unit_delete: 'Hapus unit',
  user_access: 'Ubah akses site pengguna',
  user_add: 'Tambah pengguna',
  user_create: 'Tambah pengguna',
  user_global_role: 'Ubah role semua site',
  user_password_change: 'Ganti password',
  user_password_reset: 'Reset password pengguna',
  user_status: 'Ubah status akun',
  user_update: 'Ubah pengguna',
})

export function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action
}

const FAIL_REASON: Record<string, string> = localized({
  unknown_user: 'Username tidak terdaftar',
  wrong_password: 'Password salah',
  inactive: 'Akun nonaktif',
  quick_login_off: 'Masuk cepat dimatikan',
  rate_limited: 'Diblokir sementara (terlalu banyak percobaan)',
})

/** Keterangan singkat satu baris (kolom Detail dan Excel). */
export function activityDetail(it: Pick<ActivityItem, 'kind' | 'entity' | 'entityId' | 'data'>): string {
  const d = it.data
  if (it.kind === 'login_failed') {
    const reason = typeof d.reason === 'string' ? (FAIL_REASON[d.reason] ?? d.reason) : ''
    const user = typeof d.username === 'string' ? tr('username "{0}"', d.username) : ''
    return [reason, user].filter(Boolean).join(', ')
  }
  if (it.kind === 'tablet_in' || it.kind === 'tablet_out') {
    const hm = typeof d.hm === 'number' ? `, HM ${d.hm}` : ''
    return `${it.entityId ?? '-'}${typeof d.shift === 'string' ? `, ${tr('shift {0}', d.shift)}` : ''}${hm}`
  }
  // id role buatan sendiri acak (`c_1a2b3c4d`), namanya ada di data
  if (it.kind === 'change' && it.entity === 'role') {
    if (typeof d.name === 'string') return d.name
    if (Array.isArray(d.changes) && d.changes.length > 0) {
      return (d.changes as RoleChange[]).map((c) => c.roleName ?? c.roleId).join(', ')
    }
  }
  if (it.kind === 'change' && it.entityId === 'fleet_limit')
    return tr('{0} jadi {1}', String(d.from), String(d.to))
  if (it.kind === 'change' && it.entity === 'app_setting') return d.to ? tr('Dinyalakan') : tr('Dimatikan')
  if (it.kind === 'change') return it.entityId ?? it.entity ?? ''
  return ''
}

/** "Chrome di Windows" dari user agent. Kosong = tidak tercatat (data lama sebelum 27 Nov 2026). */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return ''
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl|node|undici|playwright/i.test(ua)
              ? tr('Skrip')
              : tr('Browser lain')
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : ''
  return os ? tr('{0} di {1}', browser, os) : browser
}

const ROLE_LABEL: Record<string, string> = localized({ ...ROLE_NAMES, operator: 'Operator' })

/** Nama role (akun control room atau operator tablet). */
export function roleLabel(role: string | null | undefined): string {
  return role ? (ROLE_LABEL[role] ?? role) : ''
}

/** `direct` = server tidak membaca IP asli (TRUST_PROXY=false, lihat docs/09-deploy.md). */
export function ipLabel(ip: string | null | undefined): string {
  if (!ip) return ''
  return ip === 'direct' ? tr('Tidak diketahui') : ip
}

/** Isi `data` sebagai daftar kunci/nilai untuk baris yang dibuka. `ua` dan `ip` sudah tampil di kolom sendiri. */
export function dataEntries(data: Record<string, unknown>): [string, string][] {
  return Object.entries(data)
    .filter(([k]) => k !== 'ua' && k !== 'ip')
    .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
}

import type { Role } from '@fms/shared'
import type { Route } from 'next'
import { localized } from '@/lib/i18n'

/** Kunci menu = kunci di `data/master/users.json > role_access`. */
export const MENU_KEYS = [
  'live',
  'overview',
  'dispatch',
  'geofences',
  'alerts',
  'chat',
  'production',
  'fuel',
  'safety',
  'maintenance',
  'playback',
  'cameras',
  'reports',
  'master',
  'settings',
] as const
export type MenuKey = (typeof MENU_KEYS)[number]

export type MenuItem = {
  key: MenuKey
  href: Route
  label: string
  /** label pendek untuk rail sempit (72 px) */
  short: string
  /** kunci akses role (beberapa menu ikut akses menu lain) */
  access: string
  group: 'monitoring' | 'controlling' | 'reporting' | 'system'
}

export const MENU: readonly MenuItem[] = localized(
  localized(
    localized([
      { key: 'live', href: '/live', label: 'Peta Live', short: 'Peta', access: 'live', group: 'monitoring' },
      {
        key: 'overview',
        href: '/overview',
        label: 'Ringkasan',
        short: 'Ringkasan',
        access: 'overview',
        group: 'monitoring',
      },
      {
        key: 'alerts',
        href: '/alerts',
        label: 'Alert Center',
        short: 'Alert',
        access: 'alerts',
        group: 'monitoring',
      },
      {
        key: 'cameras',
        href: '/cameras',
        label: 'Kamera',
        short: 'Kamera',
        access: 'cameras',
        group: 'monitoring',
      },
      {
        key: 'dispatch',
        href: '/dispatch',
        label: 'Dispatch',
        short: 'Dispatch',
        access: 'dispatch',
        group: 'controlling',
      },
      {
        key: 'chat',
        href: '/chat',
        label: 'Komunikasi',
        short: 'Chat',
        access: 'chat',
        group: 'controlling',
      },
      {
        key: 'geofences',
        href: '/geofences',
        label: 'Rute & Geofence',
        short: 'Rute',
        access: 'dispatch',
        group: 'controlling',
      },
      {
        key: 'maintenance',
        href: '/maintenance',
        label: 'Breakdown',
        short: 'Breakdown',
        access: 'maintenance',
        group: 'controlling',
      },
      {
        key: 'production',
        href: '/production',
        label: 'Produksi & Ritase',
        short: 'Produksi',
        access: 'production',
        group: 'reporting',
      },
      { key: 'fuel', href: '/fuel', label: 'BBM', short: 'BBM', access: 'fuel', group: 'reporting' },
      {
        key: 'safety',
        href: '/safety',
        label: 'Safety',
        short: 'Safety',
        access: 'safety',
        group: 'reporting',
      },
      {
        key: 'playback',
        href: '/playback',
        label: 'Playback',
        short: 'Playback',
        access: 'playback',
        group: 'reporting',
      },
      {
        key: 'reports',
        href: '/reports',
        label: 'Laporan',
        short: 'Laporan',
        access: 'reports',
        group: 'reporting',
      },
      {
        key: 'master',
        href: '/master',
        label: 'Master Data',
        short: 'Master',
        access: 'master',
        group: 'system',
      },
      {
        key: 'settings',
        href: '/settings',
        label: 'Pengaturan',
        short: 'Atur',
        access: 'settings',
        group: 'system',
      },
    ]),
  ),
)

export const ROLE_LABEL: Record<Role, string> = localized(
  localized(
    localized({
      dispatcher: 'Dispatcher',
      safety: 'Safety',
      manager: 'Manajemen',
      maintenance: 'Maintenance',
      admin: 'Admin',
      developer: 'Developer',
    }),
  ),
)

export type RoleAccess = Record<Role, readonly string[]>

export function canAccess(access: RoleAccess, role: Role, accessKey: string): boolean {
  const list = access[role] ?? []
  return list.includes('*') || list.includes(accessKey)
}

export function menuFor(access: RoleAccess, role: Role): MenuItem[] {
  return MENU.filter((m) => canAccess(access, role, m.access))
}

/** Halaman pertama setelah login: menu pertama di daftar akses role. */
export function homeFor(access: RoleAccess, role: Role): Route {
  const first = (access[role] ?? []).find((k) => k !== '*')
  const item = MENU.find((m) => m.key === first)
  return item?.href ?? '/live'
}

/** Menu yang cocok untuk sebuah path (mis. /live/abc -> live). */
export function menuForPath(pathname: string): MenuItem | undefined {
  return MENU.find((m) => pathname === m.href || pathname.startsWith(`${m.href}/`))
}

/**
 * Validasi parameter `next` setelah login: hanya path internal yang dikenal menu (cegah open redirect,
 * termasuk trik `//host` dan `/\\host`).
 */
export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  if (!/^\/(?![/\\])[A-Za-z0-9/_\-?=&.%]*$/.test(raw)) return null
  const pathname = raw.split('?')[0] ?? ''
  return menuForPath(pathname) ? raw : null
}

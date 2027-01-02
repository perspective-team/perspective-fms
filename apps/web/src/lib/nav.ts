import { canAccess } from '@fms/domain'
import {
  ACCESS_CATALOG,
  type AccessGroup,
  type AccessKey,
  type AccessMap,
  ROLE_NAMES,
  type RoleId,
} from '@fms/shared'
import type { Route } from 'next'
import { localized } from '@/lib/i18n'
import { splitSite } from '@/lib/site-path'

/** Menu rail = kunci katalog hak akses (`packages/shared/src/access.ts`) yang punya halaman. */
export type MenuItem = {
  key: AccessKey
  href: Route
  label: string
  /** label pendek untuk rail sempit (72 px) */
  short: string
  /** isi menu singkat, tampil sebagai tooltip rail */
  description: string
  group: AccessGroup
}

/** Halaman per kunci. Kunci tanpa entri tidak tampil di rail. */
const NAV: Partial<Record<AccessKey, { href: Route; short: string }>> = {
  live: { href: '/live', short: 'Monitor' },
  units: { href: '/units', short: 'Unit' },
  overview: { href: '/overview', short: 'Ringkasan' },
  alerts: { href: '/alerts', short: 'Update' },
  attendance: { href: '/attendance', short: 'Hadir' },
  operators: { href: '/operators', short: 'Operator' },
  cameras: { href: '/cameras', short: 'Kamera' },
  dispatch: { href: '/dispatch', short: 'Dispatch' },
  p2h: { href: '/p2h', short: 'P2H' },
  chat: { href: '/chat', short: 'Chat' },
  geofences: { href: '/site', short: 'Editor' },
  site_editor: { href: '/site/editor', short: 'Editor' },
  maintenance: { href: '/maintenance', short: 'Breakdown' },
  cutover: { href: '/cutover', short: 'Koreksi' },
  performance: { href: '/performance', short: 'Performance' },
  production: { href: '/production', short: 'Produksi' },
  fuel: { href: '/fuel', short: 'Fuel' },
  safety: { href: '/safety', short: 'Safety' },
  playback: { href: '/playback', short: 'Playback' },
  reports: { href: '/reports', short: 'Laporan' },
  master: { href: '/master', short: 'Master' },
  settings: { href: '/settings', short: 'Atur' },
  shifts: { href: '/shifts', short: 'Shift' },
  access: { href: '/access', short: 'Akses' },
  activity: { href: '/activity', short: 'Log' },
}

const MENU_RAW: MenuItem[] = ACCESS_CATALOG.flatMap((c) => {
  const nav = NAV[c.key]
  return nav
    ? [
        {
          key: c.key,
          href: nav.href,
          label: c.label,
          short: nav.short,
          description: c.description,
          group: c.group,
        },
      ]
    : []
})

export const MENU: readonly MenuItem[] = localized(localized(localized(MENU_RAW)))

/**
 * Site Editor satu menu dengan dua tampilan: role yang boleh View masuk lewat View, Editor view dibuka dari tombol di
 * halamannya. Role yang cuma punya Editor view melihat menunya sendiri.
 */
export function menuKeyOf(key: AccessKey, keys: readonly AccessKey[]): AccessKey {
  return key === 'site_editor' && keys.includes('geofences') ? 'geofences' : key
}

/** Kunci yang punya halaman (boleh jadi halaman awal). */
export const PAGE_KEYS: readonly AccessKey[] = MENU_RAW.map((m) => m.key)

export const GROUP_LABEL: Record<AccessGroup, string> = localized(
  localized(
    localized({
      monitoring: 'Monitoring',
      controlling: 'Controlling',
      reporting: 'Reporting',
      system: 'Sistem',
    }),
  ),
)

export const ROLE_LABEL: Record<RoleId, string> = localized(localized(localized({ ...ROLE_NAMES })))

export function menuFor(access: AccessMap, role: RoleId): MenuItem[] {
  return MENU.filter((m) => canAccess(access, role, m.key))
}

/**
 * Halaman pertama setelah login: halaman awal role kalau boleh dibuka, selain itu menu pertama yang boleh.
 * Role tanpa halaman sama sekali: null (jangan redirect, cegah redirect berulang).
 */
export function homeFor(access: AccessMap, role: RoleId): Route | null {
  const entry = access[role]
  if (!entry) return null
  const home = MENU.find((m) => m.key === entry.homeKey)
  if (home && canAccess(access, role, home.key)) return home.href
  return menuFor(access, role)[0]?.href ?? null
}

/** Menu yang cocok untuk sebuah path (mis. /live/abc -> live). Href terpanjang menang (/site/editor bukan /site). */
export function menuForPath(pathname: string): MenuItem | undefined {
  let best: MenuItem | undefined
  for (const m of MENU)
    if (
      (pathname === m.href || pathname.startsWith(`${m.href}/`)) &&
      m.href.length > (best?.href.length ?? 0)
    )
      best = m
  return best
}

/** Di path: `//`, segmen `.` dan `..`, serta bentuk encoded dari titik, garis miring, dan karakter kontrol. */
const UNSAFE_PATH = /\/\/|\/\.{1,2}(?:\/|$)|%(?:[01]|2[ef]|5c|7f)/i

/**
 * Validasi parameter `next` setelah login: cuma halaman menu, dengan atau tanpa awalan site, atau `/<site>` saja.
 * Query bebas (ASCII tanpa `\`): cuma path yang menentukan tujuan. Mencegah open redirect (`//host`, `/\host`) dan
 * pindah ke site lain lewat `..`. Akses ke site-nya dicek pemanggil.
 */
export function safeNextPath(raw: unknown): { site: string | null; path: string } | null {
  if (typeof raw !== 'string' || raw.length > 300) return null
  const [, rawPath = ''] = /^(\/[A-Za-z0-9/_\-=&.%]*)(?:\?[ -[\]-~]*)?$/.exec(raw) ?? []
  if (!rawPath || UNSAFE_PATH.test(rawPath)) return null
  const next = splitSite(raw)
  const pathname = next.path.split('?')[0] ?? ''
  return menuForPath(pathname) || (next.site && pathname === '/') ? next : null
}

/**
 * Alamat per site: `/mbma/live`. Aman di server dan browser, jadi tanpa hook (hook ada di `site-router.ts`).
 * Jangan menyimpan site di variabel modul: di server nilainya tertukar antar request.
 */
import { RESERVED_SITE_IDS, SITE_ID_RE } from '@fms/shared'

/** Alamat yang sama untuk semua site, tidak pernah berawalan. `/api/map` bukan global, isinya per site. */
const GLOBAL_PATHS = [
  '/login',
  '/sites',
  '/tv',
  '/users',
  '/password',
  '/api/auth',
  '/api/health',
  '/api/brand',
  '/api/users',
  '/api/sites',
  '/map',
  '/brand',
  '/media',
  '/_next',
]

export function isGlobalPath(path: string): boolean {
  const pathname = path.split(/[?#]/)[0] ?? ''
  return GLOBAL_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/** Query dan hash ikut di `path`. Segmen pertama yang tidak sah atau terlarang (`/live`) = tanpa site. */
export function splitSite(pathname: string): { site: string | null; path: string } {
  const [, site = '', rest = ''] = /^\/([^/?#]+)(.*)$/.exec(pathname) ?? []
  // satu `/` di depan: `//host` atau `/\host` dibaca browser sebagai alamat host lain
  if (!SITE_ID_RE.test(site) || RESERVED_SITE_IDS.includes(site))
    return { site: null, path: pathname.replace(/^[/\\]+/, '/') }
  return { site, path: rest.replace(/^[/\\]*/, '/') }
}

/** Alamat luar, relatif (`?tab=x`), global, atau yang sudah berawalan site tidak diubah. */
export function withSite(site: string | null, path: string): string {
  if (!site || !path.startsWith('/') || isGlobalPath(path) || splitSite(path).site) return path
  return `/${site}${path.replace(/^\/(?=$|[?#])/, '')}`
}

export function stripSite(pathname: string): string {
  return splitSite(pathname).path
}

function browserSite(): string | null {
  return typeof window === 'undefined' ? null : splitSite(window.location.pathname).site
}

/** Untuk fetch, EventSource, dan peta. `href`/`src` yang dirender pakai `useSitePath()`: di server ini tanpa awalan. */
export function sitePath(path: string): string {
  return withSite(browserSite(), path)
}

/** Kunci penyimpanan browser per site: 'fms.tour' jadi 'fms.tour:mbma'. */
export function siteKey(key: string): string {
  const site = browserSite()
  return site ? `${key}:${site}` : key
}

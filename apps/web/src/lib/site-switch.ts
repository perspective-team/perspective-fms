import { stripSite, withSite } from './site-path'

/** Halaman yang sama di site lain. Detail unit jadi daftar unit (unitnya tidak ada di sana), query tidak ikut. */
export function switchTarget(siteId: string, pathname: string): string {
  return withSite(siteId, stripSite(pathname).replace(/^\/units\/.*/, '/units'))
}

import 'server-only'
import { type Brand, brandFilePath, loadBrand, readRepoFile } from '@fms/shared/config'
import type { BrandLite } from '@/lib/brand'

/** `?v=<merek>`: ganti merek = URL baru, jadi logo lama di cache browser tidak terpakai. */
const url = (b: Brand, file: string) => `/api/brand/${file}?v=${b.id}`

/** Merek aktif dalam bentuk kecil untuk klien (lewat BrandProvider di layout akar). */
export function brandLite(): BrandLite {
  const b = loadBrand()
  const logo = (l: Brand['logo']) => ({
    onDark: url(b, l.on_dark),
    onLight: url(b, l.on_light),
    ratio: l.ratio,
  })
  return {
    id: b.id,
    name: b.name,
    short: b.short,
    mark: logo(b.mark),
    logo: logo(b.logo),
    full: logo(b.full),
    intro: b.intro ?? null,
  }
}

/** URL favicon dan ikon aplikasi merek aktif (metadata dan manifest). */
export function brandIcons() {
  const b = loadBrand()
  return { name: b.name, short: b.short, favicon: url(b, b.favicon), appIcon: url(b, b.app_icon) }
}

const TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' }

/** Isi file logo merek aktif, null kalau nama tidak ada di brand.json (bukan file sembarang di repo). */
export function brandFile(name: string): { body: Buffer; type: string } | null {
  const path = brandFilePath(name)
  const type = TYPES[name.split('.').pop()?.toLowerCase() ?? '']
  if (!path || !type) return null
  return { body: readRepoFile(path), type }
}

import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { withSite } from '@/lib/site-path'
import { brandIcons } from '@/server/modules/brand/brand.service'
import { SITE_HEADER } from '@/server/site-context'

// merek dibaca saat request (FMS_BRAND bisa beda per server, image sama)
export const dynamic = 'force-dynamic'

/** PWA tablet operator: buka dari layar utama tablet Android, tampil layar penuh landscape. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const site = (await headers()).get(SITE_HEADER)
  const b = brandIcons()
  return {
    name: `${b.name} Tablet Operator`,
    short_name: b.name,
    start_url: withSite(site, '/tablet'),
    display: 'fullscreen',
    orientation: 'landscape',
    background_color: '#1b1a17',
    theme_color: '#1b1a17',
    icons: [{ src: b.appIcon, sizes: '512x512', type: 'image/png' }],
  }
}

import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { Providers } from '@/components/providers'
import './globals.css'
import { INTRO_BOOT_SCRIPT } from '@/lib/brand'
import { localized } from '@/lib/i18n'
import { THEME_BOOT_SCRIPT } from '@/lib/theme'
import { applyRequestLocale } from '@/server/i18n'
import { brandIcons, brandLite } from '@/server/modules/brand/brand.service'

// Archivo variable: sumbu berat + lebar (wdth 62 sampai 125) untuk hierarki tipografi.
// Metrik asli (ascent 878, descent 210) menaruh tengah kotak teks 334 unit di atas baseline, padahal tengah
// huruf kecil 263 dan kapital 343: teks di pil/tombol/baris ikon terlihat turun. Override menaruh tengahnya
// di 302 (jumlah ascent + descent tetap 1088, tinggi baris tidak berubah).
// shortcut: cuma subset latin; huruf latin-ext (mis. ā, ł) jatuh ke font cadangan, tambah file kalau perlu.
const archivo = localFont({
  src: '../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-archivo',
  display: 'swap',
  declarations: [
    { prop: 'font-stretch', value: '62% 125%' },
    { prop: 'ascent-override', value: '84.6%' },
    { prop: 'descent-override', value: '24.2%' },
    { prop: 'line-gap-override', value: '0%' },
  ],
})

/** Nama tab, favicon, dan nama aplikasi dari merek aktif (data/brands, bawaan Beyond The Pit). */
export function generateMetadata(): Metadata {
  const b = brandIcons()
  return localized({
    title: { default: b.name, template: `%s | ${b.name}` },
    description: 'Fleet Management System tambang: monitoring, controlling, reporting.',
    applicationName: b.name,
    icons: { icon: [{ url: b.favicon, type: 'image/svg+xml' }], apple: b.appIcon },
  })
}

export const viewport: Viewport = {
  themeColor: [{ color: '#1b1a17' }],
  colorScheme: 'dark light',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await applyRequestLocale()
  const brand = brandLite()
  return (
    <html lang={locale} data-theme="dark" className={archivo.variable} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: skrip statis kecil, tema terang sebelum render */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {brand.intro ? (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: skrip statis kecil, animasi pembuka sebelum render
          <script dangerouslySetInnerHTML={{ __html: INTRO_BOOT_SCRIPT }} />
        ) : null}
      </head>
      <body>
        <Providers locale={locale} brand={brand}>
          {children}
        </Providers>
      </body>
    </html>
  )
}

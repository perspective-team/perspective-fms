import type { Metadata, Viewport } from 'next'
import { Archivo } from 'next/font/google'
import { Providers } from '@/components/providers'
import './globals.css'
import { localized } from '@/lib/i18n'
import { THEME_BOOT_SCRIPT } from '@/lib/theme'
import { applyRequestLocale } from '@/server/i18n'

// Archivo variable: sumbu berat + lebar (wdth 62 sampai 125) untuk hierarki tipografi.
const archivo = Archivo({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
})

export const metadata: Metadata = localized(
  localized({
    title: { default: 'Perspective FMS', template: '%s | Perspective FMS' },
    description: 'Fleet Management System tambang: monitoring, controlling, reporting.',
    applicationName: 'Perspective FMS',
  }),
)

export const viewport: Viewport = {
  themeColor: [{ color: '#1b1a17' }],
  colorScheme: 'dark light',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await applyRequestLocale()
  return (
    <html lang={locale} data-theme="dark" className={archivo.variable} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: skrip statis kecil, tema terang sebelum render */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  )
}

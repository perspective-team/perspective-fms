import type { Metadata, Viewport } from 'next'
import { Archivo } from 'next/font/google'
import { Providers } from '@/components/providers'
import './globals.css'

// Archivo variable: sumbu berat + lebar (wdth 62 sampai 125) untuk hierarki tipografi.
const archivo = Archivo({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
})

export const metadata: Metadata = {
  title: { default: 'Perspective FMS', template: '%s | Perspective FMS' },
  description: 'Fleet Management System tambang: monitoring, controlling, reporting.',
  applicationName: 'Perspective FMS',
}

export const viewport: Viewport = {
  themeColor: [{ color: '#1b1a17' }],
  colorScheme: 'dark light',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" data-theme="dark" className={archivo.variable} suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}

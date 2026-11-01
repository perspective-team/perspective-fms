import type { Metadata, Viewport } from 'next'
import { TabletApp } from '@/components/tablet/tablet-app'
import { translate } from '@/lib/i18n'
import { requestLocale } from '@/server/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await requestLocale(), 'Tablet operator'), manifest: '/manifest.webmanifest' }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export default function TabletPage() {
  return <TabletApp />
}

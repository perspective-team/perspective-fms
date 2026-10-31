import type { Metadata, Viewport } from 'next'
import { TabletApp } from '@/components/tablet/tablet-app'

export const metadata: Metadata = {
  title: 'Tablet operator',
  manifest: '/manifest.webmanifest',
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

import type { Metadata, Viewport } from 'next'
import { DisplayTimeZoneSync } from '@/components/shell/display-tz-sync'
import { TabletApp } from '@/components/tablet/tablet-app'
import { ConfirmHost } from '@/components/ui/confirm-dialog'
import { translate } from '@/lib/i18n'
import { syncDisplayTimeZone } from '@/server/display-tz'
import { requestLocale } from '@/server/i18n'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await requestLocale(), 'Tablet operator'), manifest: '/manifest.webmanifest' }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export default async function TabletPage() {
  const tz = await syncDisplayTimeZone()
  return (
    <>
      <DisplayTimeZoneSync tz={tz} />
      <TabletApp />
      <ConfirmHost />
    </>
  )
}

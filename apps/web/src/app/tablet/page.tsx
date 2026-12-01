import { siteTimeZone } from '@fms/domain'
import type { Metadata, Viewport } from 'next'
import { DisplayTimeZoneSync } from '@/components/shell/display-tz-sync'
import { TabletApp } from '@/components/tablet/tablet-app'
import { ConfirmHost } from '@/components/ui/confirm-dialog'
import { translate } from '@/lib/i18n'
import { syncDisplayTimeZone } from '@/server/display-tz'
import { requestLocale } from '@/server/i18n'
import { syncShiftSchedule } from '@/server/shift-schedule'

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
  // profil site (zona waktu site) ikut jadwal shift
  const [, tz] = await Promise.all([syncShiftSchedule(), syncDisplayTimeZone()])
  return (
    <>
      <DisplayTimeZoneSync tz={tz} siteTz={siteTimeZone()} />
      <TabletApp />
      <ConfirmHost />
    </>
  )
}

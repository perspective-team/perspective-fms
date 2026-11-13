import { SettingsNav } from '@/components/settings/settings-nav'
import { SettingsView } from '@/components/settings/settings-view'
import { localized } from '@/lib/i18n'
import { env } from '@/server/env'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Pengaturan')))

export default function SettingsPage() {
  return <SettingsView nav={<SettingsNav />} demo={env().DEMO_PANEL_ENABLED} />
}

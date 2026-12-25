import { SettingsNav } from '@/components/settings/settings-nav'
import { SettingsView } from '@/components/settings/settings-view'
import { localized } from '@/lib/i18n'
import { enterSite } from '@/server/auth/session'
import { env } from '@/server/env'
import { pageTitle } from '@/server/i18n'
import { haulTypes } from '@/server/modules/reports/reports.service'

export const generateMetadata = localized(localized(pageTitle('Pengaturan')))

export default async function SettingsPage() {
  const { user } = await enterSite()
  return (
    <SettingsView
      nav={<SettingsNav />}
      demo={env().DEMO_PANEL_ENABLED}
      developer={user.role === 'developer'}
      haulPlan={(await haulTypes()).length > 0}
    />
  )
}

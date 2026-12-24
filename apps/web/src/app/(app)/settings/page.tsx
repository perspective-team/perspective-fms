import { SettingsNav } from '@/components/settings/settings-nav'
import { SettingsView } from '@/components/settings/settings-view'
import { localized } from '@/lib/i18n'
import { currentUser } from '@/server/auth/session'
import { env } from '@/server/env'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = localized(localized(pageTitle('Pengaturan')))

export default async function SettingsPage() {
  await applyRequestSite()
  const user = await currentUser()
  return (
    <SettingsView
      nav={<SettingsNav />}
      demo={env().DEMO_PANEL_ENABLED}
      developer={user?.role === 'developer'}
    />
  )
}

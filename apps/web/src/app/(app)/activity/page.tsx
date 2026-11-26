import { ActivityView } from '@/components/activity/activity-view'
import { SettingsNav } from '@/components/settings/settings-nav'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Log aktivitas')))

export default function ActivityPage() {
  return <ActivityView nav={<SettingsNav />} />
}

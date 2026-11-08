import { SettingsNav } from '@/components/settings/settings-nav'
import { ShiftsView } from '@/components/shifts/shifts-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Jam shift')))

export default function ShiftsPage() {
  return <ShiftsView nav={<SettingsNav />} />
}

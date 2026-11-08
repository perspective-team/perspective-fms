import { FuelView } from '@/components/reports/fuel-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Fuel')))

export default function Page() {
  return <FuelView />
}

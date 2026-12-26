import { OverviewView } from '@/components/reports/overview-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Ringkasan')))

export default function OverviewPage() {
  return <OverviewView mode="shift" />
}

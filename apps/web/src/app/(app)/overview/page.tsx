import { OverviewView } from '@/components/reports/overview-view'
import { localized } from '@/lib/i18n'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'
import { haulTypes } from '@/server/modules/reports/reports.service'

export const generateMetadata = localized(localized(pageTitle('Ringkasan')))

export default async function OverviewPage() {
  await enterSite()
  return <OverviewView haulTypes={await haulTypes()} />
}

import { loadSiteConfig } from '@fms/shared/config'
import { ReportsView } from '@/components/reports/reports-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = localized(localized(pageTitle('Laporan')))

export default async function ReportsPage() {
  await applyRequestSite()
  return <ReportsView siteName={loadSiteConfig().site.name} />
}

import { ProductionView } from '@/components/reports/production-view'
import { localized } from '@/lib/i18n'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'
import { haulTypes } from '@/server/modules/reports/reports.service'

export const generateMetadata = localized(localized(pageTitle('Produksi & Ritase')))

export default async function Page() {
  await enterSite()
  return <ProductionView split={(await haulTypes()).length > 0} />
}

import { ProductionView } from '@/components/reports/production-view'
import { localized } from '@/lib/i18n'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Produksi & Ritase')))

export default async function Page() {
  await enterSite()
  return <ProductionView />
}

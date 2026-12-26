import { ProductionView } from '@/components/reports/production-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Produksi & Ritase')))

export default function Page() {
  return <ProductionView />
}

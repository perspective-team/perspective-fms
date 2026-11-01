import { MasterView } from '@/components/master/master-view'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Master Data')

export default function MasterPage() {
  return <MasterView />
}

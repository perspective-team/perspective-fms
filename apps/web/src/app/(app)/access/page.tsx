import { AccessView } from '@/components/access/access-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Hak akses')))

export default function AccessPage() {
  return <AccessView />
}

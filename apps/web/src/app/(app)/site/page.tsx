import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Site Editor')))

/** View. Isinya di layout.tsx. */
export default function SitePage() {
  return null
}

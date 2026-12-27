import { CutoverView } from '@/components/cutover/cutover-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Koreksi & tutup shift')))

export default function Page() {
  return <CutoverView />
}

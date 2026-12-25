import { CutoverView } from '@/components/cutover/cutover-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Cutover shift')))

export default function Page() {
  return <CutoverView />
}

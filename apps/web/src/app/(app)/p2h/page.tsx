import { P2hApprovalView } from '@/components/p2h/p2h-approval-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Approval P2H')))

export default function Page() {
  return <P2hApprovalView />
}

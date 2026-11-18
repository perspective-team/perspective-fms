import { Suspense } from 'react'
import { AlertsView } from '@/components/alerts/alerts-view'
import { PageBody } from '@/components/shell/page-header'
import { LoadingRows } from '@/components/states/states'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Alert Center')

export default function AlertsPage() {
  return (
    <Suspense
      fallback={
        <PageBody>
          <LoadingRows rows={8} />
        </PageBody>
      }
    >
      <AlertsView />
    </Suspense>
  )
}

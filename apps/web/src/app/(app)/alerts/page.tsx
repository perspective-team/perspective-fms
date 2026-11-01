import { Suspense } from 'react'
import { AlertsView } from '@/components/alerts/alerts-view'
import { LoadingRows } from '@/components/states/states'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Alert Center')

export default function AlertsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <LoadingRows rows={8} />
        </div>
      }
    >
      <AlertsView />
    </Suspense>
  )
}

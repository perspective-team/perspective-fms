import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AlertsView } from '@/components/alerts/alerts-view'
import { LoadingRows } from '@/components/states/states'

export const metadata: Metadata = { title: 'Alert Center' }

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

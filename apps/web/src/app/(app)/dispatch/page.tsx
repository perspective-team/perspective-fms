import { Suspense } from 'react'
import { DispatchView } from '@/components/dispatch/dispatch-view'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Dispatch')

export default function DispatchPage() {
  return (
    <Suspense>
      <DispatchView />
    </Suspense>
  )
}

import { Suspense } from 'react'
import { DispatchBoard } from '@/components/dispatch/dispatch-board'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Dispatch')

export default function DispatchPage() {
  return (
    <Suspense>
      <DispatchBoard />
    </Suspense>
  )
}

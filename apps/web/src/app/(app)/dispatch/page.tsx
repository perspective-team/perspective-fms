import type { Metadata } from 'next'
import { Suspense } from 'react'
import { DispatchBoard } from '@/components/dispatch/dispatch-board'

export const metadata: Metadata = { title: 'Dispatch' }

export default function DispatchPage() {
  return (
    <Suspense>
      <DispatchBoard />
    </Suspense>
  )
}

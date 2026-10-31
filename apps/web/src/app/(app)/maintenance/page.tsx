import type { Metadata } from 'next'
import { BreakdownBoard } from '@/components/breakdowns/breakdown-board'

export const metadata: Metadata = { title: 'Breakdown' }

export default function MaintenancePage() {
  return <BreakdownBoard />
}

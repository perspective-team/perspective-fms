import type { Metadata } from 'next'
import { OverviewView } from '@/components/reports/overview-view'

export const metadata: Metadata = { title: 'Ringkasan' }

export default function OverviewPage() {
  return <OverviewView />
}

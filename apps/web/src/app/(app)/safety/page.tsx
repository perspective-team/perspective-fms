import type { Metadata } from 'next'
import { SafetyView } from '@/components/reports/safety-view'

export const metadata: Metadata = { title: 'Safety' }

export default function Page() {
  return <SafetyView />
}

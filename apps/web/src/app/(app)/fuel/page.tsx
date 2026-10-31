import type { Metadata } from 'next'
import { FuelView } from '@/components/reports/fuel-view'

export const metadata: Metadata = { title: 'BBM' }

export default function Page() {
  return <FuelView />
}

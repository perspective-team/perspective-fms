import type { Metadata } from 'next'
import { ProductionView } from '@/components/reports/production-view'

export const metadata: Metadata = { title: 'Produksi & Ritase' }

export default function Page() {
  return <ProductionView />
}

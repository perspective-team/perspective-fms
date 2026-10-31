import { Fuel } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'BBM' }

export default function FuelPage() {
  return (
    <PageBody>
      <PageHeader
        title="BBM"
        description="Konsumsi, fuel rate, fuel ratio, dan rekonsiliasi isi ulang per unit."
      />
      <EmptyState
        icon={Fuel}
        title="Belum ada data BBM"
        description="Data flow meter masuk dan balik dari tiap unit akan diringkas per jam di sini."
      />
    </PageBody>
  )
}

import { Wrench } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Breakdown & Maintenance' }

export default function MaintenancePage() {
  return (
    <PageBody>
      <PageHeader
        title="Breakdown & Maintenance"
        description="Unit rusak, penugasan mekanik, dan statistik ketersediaan alat."
      />
      <EmptyState
        icon={Wrench}
        title="Belum ada breakdown hari ini"
        description="Laporan dari tablet operator akan muncul di sini."
      />
    </PageBody>
  )
}

import { Bell } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Alert Center' }

export default function AlertsPage() {
  return (
    <PageBody>
      <PageHeader
        title="Alert Center"
        description="Semua kejadian yang perlu ditindaklanjuti: breakdown, overspeed, BBM, zona terlarang."
      />
      <EmptyState
        icon={Bell}
        title="Belum ada alert"
        description="Alert dari tablet operator dan deteksi otomatis worker akan masuk ke sini."
      />
    </PageBody>
  )
}

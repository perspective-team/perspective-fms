import { ArrowLeftRight } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Dispatch' }

export default function DispatchPage() {
  return (
    <PageBody>
      <PageHeader
        title="Dispatch"
        description="Atur truk antar fleet, kirim perintah ke tablet, dan tinjau saran otomatis."
      />
      <EmptyState
        icon={ArrowLeftRight}
        title="Papan dispatch belum aktif"
        description="Kartu truk per fleet, match factor, dan saran pindah truk akan muncul di sini."
      />
    </PageBody>
  )
}

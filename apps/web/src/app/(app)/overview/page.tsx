import { Gauge } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Ringkasan' }

export default function OverviewPage() {
  return (
    <PageBody>
      <PageHeader
        title="Ringkasan"
        description="Produksi, ketersediaan alat, dan BBM shift berjalan dibanding target."
      />
      <EmptyState
        icon={Gauge}
        title="Belum ada angka shift ini"
        description="Ringkasan terisi otomatis dari ritase, model waktu, dan BBM yang dihitung worker."
      />
    </PageBody>
  )
}

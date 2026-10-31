import { FileSpreadsheet } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Laporan' }

export default function ReportsPage() {
  return (
    <PageBody>
      <PageHeader
        title="Laporan"
        description="Laporan produksi, BBM, safety, dan breakdown dengan export Excel dan cetak."
      />
      <EmptyState
        icon={FileSpreadsheet}
        title="Belum ada laporan dibuat"
        description="Pilih jenis laporan dan periode untuk melihat dan mengunduh laporan."
      />
    </PageBody>
  )
}

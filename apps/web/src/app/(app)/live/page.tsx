import { Map as MapIcon } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Peta Live' }

export default function LivePage() {
  return (
    <PageBody>
      <PageHeader title="Peta Live" description="Posisi, status, dan aktivitas 38 unit secara real-time." />
      <EmptyState
        icon={MapIcon}
        title="Peta live sedang disiapkan"
        description="Unit akan bergerak di peta begitu simulator dan worker menyala. Daftar armada dan feed kejadian tampil di panel samping."
      />
    </PageBody>
  )
}

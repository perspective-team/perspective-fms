import { Database } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Master Data' }

export default function MasterPage() {
  return (
    <PageBody>
      <PageHeader title="Master Data" description="Unit, operator, jalan, dan kode delay." />
      <EmptyState
        icon={Database}
        title="Master data belum ditampilkan"
        description="Daftar unit, operator, jalan, dan kode delay dari database akan tampil di sini."
      />
    </PageBody>
  )
}

import { ShieldAlert } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Safety' }

export default function SafetyPage() {
  return (
    <PageBody>
      <PageHeader title="Safety" description="Overspeed, pelanggaran zona, dan skor safety operator." />
      <EmptyState
        icon={ShieldAlert}
        title="Belum ada kejadian safety"
        description="Overspeed dan pelanggaran zona akan tercatat lengkap dengan lokasi dan operator."
      />
    </PageBody>
  )
}

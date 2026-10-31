import { Settings } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Pengaturan' }

export default function SettingsPage() {
  return (
    <PageBody>
      <PageHeader title="Pengaturan" description="Aturan site: batas speed, idle, ritase, dan BBM." />
      <EmptyState
        icon={Settings}
        title="Pengaturan belum tersedia"
        description="Aturan dari site.json akan bisa dilihat di sini."
      />
    </PageBody>
  )
}

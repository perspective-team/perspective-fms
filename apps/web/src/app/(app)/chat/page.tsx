import { MessageSquare } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Komunikasi' }

export default function ChatPage() {
  return (
    <PageBody>
      <PageHeader
        title="Komunikasi"
        description="Pesan dua arah dengan operator dan broadcast ke semua unit atau per fleet."
      />
      <EmptyState
        icon={MessageSquare}
        title="Belum ada percakapan"
        description="Pesan dari tablet operator akan muncul di sini. Mulai dengan broadcast ke semua unit."
      />
    </PageBody>
  )
}

import { History } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Playback' }

export default function PlaybackPage() {
  return (
    <PageBody>
      <PageHeader title="Playback" description="Putar ulang pergerakan unit pada periode tertentu." />
      <EmptyState
        icon={History}
        title="Belum ada jejak untuk diputar"
        description="Jejak GPS shift berjalan akan bisa diputar ulang di sini."
      />
    </PageBody>
  )
}

import { Tablet } from 'lucide-react'
import type { Metadata } from 'next'
import { Wordmark } from '@/components/brand/logo'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Tablet operator' }

export default function TabletPage() {
  return (
    <main className="flex min-h-dvh flex-col gap-8 p-8">
      <Wordmark />
      <EmptyState
        icon={Tablet}
        title="Tablet operator belum dipasang ke unit"
        description="Layar navigasi, status, lapor breakdown, dan chat untuk operator akan tampil di sini."
      />
    </main>
  )
}

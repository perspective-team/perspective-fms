import { Route } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Rute & Geofence' }

export default function GeofencesPage() {
  return (
    <PageBody>
      <PageHeader
        title="Rute & Geofence"
        description="Kelola area muat, area buang, zona speed, area terlarang, dan rute tugas."
      />
      <EmptyState
        icon={Route}
        title="Editor rute belum aktif"
        description="Geofence dan rute dari peta site akan bisa diubah di sini."
      />
    </PageBody>
  )
}

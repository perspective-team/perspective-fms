import { ChartColumn } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Produksi & Ritase' }

export default function ProductionPage() {
  return (
    <PageBody>
      <PageHeader
        title="Produksi & Ritase"
        description="Ritase dan volume per jam, per fleet, dan per unit, dihitung otomatis dari geofence."
      />
      <EmptyState
        icon={ChartColumn}
        title="Belum ada ritase tercatat"
        description="Setiap ritase yang terdeteksi dari geofence muat dan buang akan masuk ke tabel dan grafik ini."
      />
    </PageBody>
  )
}

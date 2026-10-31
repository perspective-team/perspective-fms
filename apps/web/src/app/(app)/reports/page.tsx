import { loadSiteConfig } from '@fms/shared/config'
import type { Metadata } from 'next'
import { ReportsView } from '@/components/reports/reports-view'

export const metadata: Metadata = { title: 'Laporan' }

export default function ReportsPage() {
  return <ReportsView siteName={loadSiteConfig().site.name} />
}

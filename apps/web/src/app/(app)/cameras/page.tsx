import { Cctv } from 'lucide-react'
import type { Metadata } from 'next'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'

export const metadata: Metadata = { title: 'Kamera' }

export default function CamerasPage() {
  return (
    <PageBody>
      <PageHeader title="Kamera" description="CCTV tambang dan dashcam unit." />
      <EmptyState
        icon={Cctv}
        title="Kamera belum terhubung"
        description="Enam CCTV tetap dan dashcam unit akan tampil di sini."
      />
    </PageBody>
  )
}

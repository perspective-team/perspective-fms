import { PageBody } from '@/components/shell/page-header'
import { LoadingRows, Skeleton } from '@/components/states/states'

/** Tampil langsung saat pindah menu, selagi server merender halaman (rail tetap di tempat). */
export default function AppLoading() {
  return (
    <PageBody className="gap-4">
      <Skeleton className="h-8 w-56" />
      <LoadingRows rows={6} />
    </PageBody>
  )
}

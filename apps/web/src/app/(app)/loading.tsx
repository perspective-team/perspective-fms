import { LoadingRows, Skeleton } from '@/components/states/states'

/** Tampil langsung saat pindah menu, selagi server merender halaman (rail tetap di tempat). */
export default function AppLoading() {
  return (
    <div className="flex flex-col gap-4 p-6">
      <Skeleton className="h-8 w-56" />
      <LoadingRows rows={6} />
    </div>
  )
}

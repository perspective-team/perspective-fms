import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-ink">{title}</h1>
        {description ? <p className="max-w-3xl text-ui text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  )
}

/**
 * Jarak tepi halaman control room: satu aturan untuk semua halaman (juga fallback memuat).
 * Rata kiri tanpa mx-auto, jadi jarak dari rail sama di setiap halaman dan lebar layar.
 */
export const PAGE_GUTTER = 'px-5 py-5'

/**
 * Wadah halaman standar (bukan halaman peta penuh seperti Site Monitor, Site, Komunikasi).
 * Isi selebar layar; halaman formulir boleh membatasi lebar dengan max-w-*, tetap rata kiri.
 */
export function PageBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex w-full flex-col gap-6', PAGE_GUTTER, className)}>{children}</div>
}

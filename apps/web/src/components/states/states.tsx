import type { LucideIcon } from 'lucide-react'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/**
 * State kosong: kalimat ajakan, bukan sekadar "tidak ada data". Isi di tengah (mendatar dan tegak) dan mengisi
 * sisa ruang induk flex; `className` bisa menambah tinggi minimum supaya area kosong terasa (mis. pengganti tabel).
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-1 flex-col items-center justify-center gap-3 rounded-control border border-dashed border-line p-6 text-center',
        className,
      )}
    >
      {Icon ? <Icon className="size-6 text-ink-3" aria-hidden /> : null}
      <div className="flex flex-col items-center gap-1">
        <p className="text-section font-semibold text-ink">{title}</p>
        {description ? <p className="max-w-prose text-ui text-ink-2">{description}</p> : null}
      </div>
      {action}
    </div>
  )
}

/** State error: apa + kenapa + cara. */
export function ErrorState({
  title = tr('Data belum bisa dimuat'),
  message,
  onRetry,
  className,
}: {
  title?: string
  message: string
  onRetry?: () => void
  className?: string
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-start gap-3 rounded-control border border-st-breakdown/40 bg-st-breakdown/5 p-5',
        className,
      )}
    >
      <div className="flex items-center gap-2 text-ink">
        <CircleAlert className="size-5 text-st-breakdown" aria-hidden />
        <p className="text-section font-semibold">{title}</p>
      </div>
      <p className="max-w-prose text-ui text-ink-2">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {tr('Coba lagi')}
        </Button>
      ) : null}
    </div>
  )
}

/** Placeholder memuat. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-control bg-surface-2', className)} />
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" className="flex flex-col gap-2" aria-busy="true" aria-label={tr('Memuat data')}>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: daftar statis
        <Skeleton key={i} className="h-9" />
      ))}
    </div>
  )
}

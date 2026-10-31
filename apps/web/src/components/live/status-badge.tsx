import type { UnitStatus } from '@fms/shared'
import { STATUS_DOT, STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Titik status + label (status tidak pernah ditampilkan cuma dengan warna). */
export function StatusBadge({
  status,
  reason,
  className,
}: {
  status: UnitStatus
  reason?: string | null
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-dense text-ink', className)}>
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 rounded-full',
          STATUS_DOT[status],
          status === 'offline' && 'opacity-60',
        )}
      />
      {STATUS_LABEL[status]}
      {reason ? <span className="text-ink-2">{reason}</span> : null}
    </span>
  )
}

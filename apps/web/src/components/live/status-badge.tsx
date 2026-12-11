import type { UnitActivity, UnitStatus } from '@fms/shared'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ACTIVITY_LABEL, STATUS_DOT, STATUS_LABEL, STATUS_TONE, type Tone } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Kelas statis per nada (Tailwind butuh string utuh). Teks label tetap `ink` supaya terbaca di dua tema; warna dibawa latar, garis, dan titik/ikon. */
const TONE: Record<Tone, { box: string; dot: string; icon: string }> = {
  operating: {
    box: 'border-st-operating/50 bg-st-operating/15',
    dot: 'bg-st-operating',
    icon: 'text-st-operating',
  },
  delay: { box: 'border-st-delay/60 bg-st-delay/15', dot: 'bg-st-delay', icon: 'text-st-delay' },
  standby: { box: 'border-st-standby/60 bg-st-standby/15', dot: 'bg-st-standby', icon: 'text-st-standby' },
  breakdown: {
    box: 'border-st-breakdown/50 bg-st-breakdown/15',
    dot: 'bg-st-breakdown',
    icon: 'text-st-breakdown',
  },
  offline: {
    box: 'border-dashed border-st-offline bg-st-offline/15',
    dot: 'bg-st-offline',
    icon: 'text-ink-3',
  },
  serious: {
    box: 'border-sev-serious/50 bg-sev-serious/15',
    dot: 'bg-sev-serious',
    icon: 'text-sev-serious',
  },
  info: { box: 'border-info/50 bg-info/15', dot: 'bg-info', icon: 'text-info' },
  neutral: { box: 'border-line bg-surface-2 text-ink-2', dot: 'bg-ink-3', icon: 'text-ink-3' },
}

/**
 * Lencana status bentuk pil: latar tipis + garis warna nada + titik atau ikon + label.
 * Satu komponen untuk semua status di control room (unit, aktivitas, breakdown, alert, perintah, kehadiran).
 */
export function Badge({
  tone,
  icon: Icon,
  dot = !Icon && tone !== 'neutral',
  title,
  fixed = false,
  className,
  children,
}: {
  tone: Tone
  icon?: LucideIcon
  dot?: boolean
  title?: string
  /** Lebar minimum sama + isi di tengah, untuk kolom tabel/daftar supaya lencana sejajar. */
  fixed?: boolean
  className?: string
  children: ReactNode
}) {
  const t = TONE[tone]
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-label leading-[normal] font-medium text-ink',
        fixed && 'min-w-28 justify-center',
        t.box,
        className,
      )}
    >
      {Icon ? (
        <Icon aria-hidden className={cn('size-3.5 shrink-0', t.icon)} />
      ) : dot ? (
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', t.dot)} />
      ) : null}
      <span className="truncate">{children}</span>
    </span>
  )
}

/** Status unit (Operasi, Delay, Standby, Breakdown, Offline) + alasan opsional. */
export function StatusBadge({
  status,
  reason,
  fixed,
  className,
}: {
  status: UnitStatus
  reason?: string | null
  fixed?: boolean
  className?: string
}) {
  return (
    <Badge tone={STATUS_TONE[status]} fixed={fixed} className={className}>
      {STATUS_LABEL[status]}
      {reason ? <span className="font-normal text-ink-2"> {reason}</span> : null}
    </Badge>
  )
}

/** Aktivitas unit (Travel load, Loading, Queue ...): lencana netral, bukan warna status. */
export function ActivityBadge({ activity, className }: { activity: UnitActivity; className?: string }) {
  return (
    <Badge tone="neutral" className={className}>
      {ACTIVITY_LABEL[activity]}
    </Badge>
  )
}

/** Titik + label tanpa pil, untuk legenda grafik dan tablet. */
export function StatusDot({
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

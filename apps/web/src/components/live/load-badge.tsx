import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** Penanda truk bermuatan atau kosong (ikon kotak + label, tidak cuma warna). */
export function LoadBadge({ loaded, className }: { loaded: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-sign border px-1.5 py-0.5 text-label',
        loaded ? 'border-accent bg-accent text-accent-ink' : 'border-line text-ink-3',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-[2px] border',
          loaded ? 'border-accent-ink bg-accent-ink' : 'border-ink-3',
        )}
      />
      {loaded ? tr('Bermuatan') : tr('Kosong')}
    </span>
  )
}

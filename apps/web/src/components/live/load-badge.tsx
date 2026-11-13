import { PackageCheck, PackageOpen } from 'lucide-react'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/**
 * Penanda truk bermuatan atau kosong: chip garis tipis, ikon + label (tidak cuma warna).
 * Ikon sama dengan penanda besar di tablet (PackageCheck / PackageOpen); ukuran dua keadaan sama.
 */
export function LoadBadge({ loaded, className }: { loaded: boolean; className?: string }) {
  const Icon = loaded ? PackageCheck : PackageOpen
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-sign border px-1.5 py-px text-label font-medium',
        loaded ? 'border-accent-line/70 text-ink' : 'border-line text-ink-2',
        className,
      )}
    >
      <Icon aria-hidden className={cn('size-3.5 shrink-0', loaded ? 'text-accent-text' : 'text-ink-3')} />
      {loaded ? tr('Bermuatan') : tr('Kosong')}
    </span>
  )
}

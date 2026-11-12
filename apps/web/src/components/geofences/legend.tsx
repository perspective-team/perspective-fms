import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** Legenda warna 4 fungsi site (token sama dengan layer peta). */
export function SiteLegend({ className }: { className?: string }) {
  const rows: [string, string][] = [
    ['bg-gf-loading', tr('Front')],
    ['bg-gf-dumping', tr('Processor')],
    ['bg-gf-destination', tr('Destination')],
    ['bg-gf-waypoint', tr('Waypoint jalan')],
  ]
  return (
    <div className={cn('rounded-control border border-line bg-surface-1 px-3 py-2', className)}>
      <p className="mb-1 text-label font-semibold text-ink-2">{tr('Legenda')}</p>
      <ul className="space-y-1">
        {rows.map(([dot, label]) => (
          <li key={label} className="flex items-center gap-2 text-label text-ink-2">
            <span aria-hidden className={cn('size-2.5 rounded-full', dot)} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}

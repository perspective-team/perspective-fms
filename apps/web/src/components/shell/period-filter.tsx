'use client'

import { localized, tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type PeriodPreset = 'shift' | 'today' | '7d' | '30d' | 'mtd'

const OPTIONS: { key: PeriodPreset; label: string }[] = localized(
  localized(
    localized([
      { key: 'shift', label: 'Shift ini' },
      { key: 'today', label: 'Hari ini' },
      { key: '7d', label: '7 hari' },
      { key: '30d', label: '30 hari' },
      { key: 'mtd', label: 'MTD' },
    ]),
  ),
)

export function PeriodFilter({
  value,
  onChange,
  options = OPTIONS.map((o) => o.key),
}: {
  value: PeriodPreset
  onChange: (p: PeriodPreset) => void
  options?: PeriodPreset[]
}) {
  return (
    <fieldset className="flex gap-1">
      <legend className="sr-only">{tr('Periode')}</legend>
      {OPTIONS.filter((o) => options.includes(o.key)).map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            'h-8 rounded-control border px-3 text-dense',
            value === o.key
              ? 'border-accent-line/60 bg-surface-3 text-ink'
              : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  )
}

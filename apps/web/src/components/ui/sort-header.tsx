'use client'

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const LOOK = {
  list: {
    th: 'sticky top-0 z-10 h-11 border-b border-line bg-surface-1 px-4 font-medium whitespace-nowrap',
    num: '',
    button: 'gap-1.5 hover:text-ink',
    buttonNum: 'flex w-full justify-end',
    buttonActive: 'text-ink',
    icon: '',
    iconActive: 'text-accent-text',
    unsorted: undefined,
  },
  report: {
    th: 'px-3 py-2 text-left font-semibold',
    num: 'text-right',
    button: 'gap-1 hover:text-accent-text',
    buttonNum: 'flex-row-reverse',
    buttonActive: '',
    icon: 'shrink-0 print:hidden',
    iconActive: 'text-ink',
    unsorted: 'none',
  },
} as const

/** Kepala kolom yang bisa diurutkan, tanpa `onSort` cuma teks. `list` = tabel lega, `report` = tabel laporan. */
export function SortHeader({
  label,
  dir,
  onSort,
  num,
  look = 'list',
}: {
  label: string
  /** null = tabel tidak diurutkan menurut kolom ini */
  dir: 'asc' | 'desc' | null
  onSort?: () => void
  num?: boolean
  look?: keyof typeof LOOK
}) {
  const l = LOOK[look]
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown
  const sorted = dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : l.unsorted
  return (
    <th scope="col" aria-sort={onSort ? sorted : undefined} className={cn(l.th, num && l.num)}>
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            'inline-flex items-center rounded-sign focus-visible:outline-2 focus-visible:outline-accent-line',
            l.button,
            num && l.buttonNum,
            dir && l.buttonActive,
          )}
        >
          {label}
          <Icon className={cn('size-3.5', l.icon, dir ? l.iconActive : 'text-ink-3')} aria-hidden />
        </button>
      ) : (
        label
      )}
    </th>
  )
}

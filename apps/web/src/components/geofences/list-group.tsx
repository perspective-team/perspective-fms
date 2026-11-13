'use client'

import { ChevronRight } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId } from 'react'
import { useStored } from '@/lib/use-stored'
import { cn } from '@/lib/utils'

/** Grup daftar yang ditutup user, diingat per daftar (`scope`). Default semua terbuka. */
export function useCollapsed(scope: string, reveal?: string | null) {
  const [closed, setClosed] = useStored<string[]>(`fms:site-groups:${scope}`, [])
  const toggle = useCallback(
    (id: string) => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    [setClosed],
  )
  // item terpilih (mis. dari klik peta) ada di grup tertutup: grup itu dibuka
  useEffect(() => {
    if (reveal) setClosed((c) => (c.includes(reveal) ? c.filter((x) => x !== reveal) : c))
  }, [reveal, setClosed])
  return { isOpen: (id: string) => !closed.includes(id), toggle }
}

/**
 * Grup akordeon di daftar kiri: header (chevron, penanda, nama, jumlah) bisa diklik untuk buka/tutup.
 * `forceOpen` (mis. ada pencarian) membuka grup tanpa mengubah yang diingat.
 */
export function ListGroup({
  label,
  count,
  open,
  forceOpen = false,
  onToggle,
  marker,
  children,
}: {
  label: string
  count: number
  open: boolean
  forceOpen?: boolean
  onToggle: () => void
  marker?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  const shown = open || forceOpen
  return (
    <section aria-label={label}>
      <h2 className="sticky top-0 z-10 bg-surface-1">
        <button
          type="button"
          onClick={onToggle}
          disabled={forceOpen}
          aria-expanded={shown}
          aria-controls={id}
          className="flex w-full items-center gap-2 px-3 pt-3 pb-1 text-left text-label font-medium text-ink-3 hover:text-ink disabled:cursor-default disabled:hover:text-ink-3"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
              shown && 'rotate-90',
            )}
          />
          {marker}
          <span className="min-w-0 truncate">{label}</span>
          <span className="ml-auto rounded-sign bg-surface-3 px-1.5 text-ink-2 tabular-nums">{count}</span>
        </button>
      </h2>
      <ul id={id} hidden={!shown}>
        {children}
      </ul>
    </section>
  )
}

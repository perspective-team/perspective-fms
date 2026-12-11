'use client'

import { ChevronRight } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId } from 'react'
import { useStored } from '@/lib/use-stored'
import { cn } from '@/lib/utils'

/**
 * Grup daftar yang dibuka/ditutup user, diingat per daftar (`scope`). Yang disimpan = grup yang berbeda dari
 * `defaultOpen` (terbuka semua, atau tertutup semua seperti daftar geofence).
 */
export function useCollapsed(scope: string, reveal?: string | null, defaultOpen = true) {
  // key lain untuk default tertutup: isi lama (daftar grup yang ditutup) tidak terbaca terbalik
  const [flipped, setFlipped] = useStored<string[]>(
    `fms:site-groups:${scope}${defaultOpen ? '' : ':open'}`,
    [],
  )
  const toggle = useCallback(
    (id: string) => setFlipped((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    [setFlipped],
  )
  // item terpilih (mis. dari klik peta) ada di grup tertutup: grup itu dibuka
  useEffect(() => {
    if (!reveal) return
    setFlipped((c) => (defaultOpen ? c.filter((x) => x !== reveal) : c.includes(reveal) ? c : [...c, reveal]))
  }, [reveal, setFlipped, defaultOpen])
  return { isOpen: (id: string) => flipped.includes(id) !== defaultOpen, toggle }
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
          <span className="ml-auto inline-flex h-4.5 min-w-5 items-center justify-center rounded-sign bg-surface-3 px-1.5 leading-none text-ink-2 tabular-nums">
            {count}
          </span>
        </button>
      </h2>
      <ul id={id} hidden={!shown}>
        {children}
      </ul>
    </section>
  )
}

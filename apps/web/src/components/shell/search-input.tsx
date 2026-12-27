'use client'

import { Search, X } from 'lucide-react'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** Kotak cari seragam (ikon kaca pembesar + tombol hapus), sama dengan Kehadiran dan Site Monitor. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-control border border-line bg-surface-2 pr-8 pl-8 text-dense text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent-line [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={tr('Hapus pencarian')}
          className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-3 hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  )
}

/** Cocok kalau semua kata di kotak cari ada di salah satu teks (huruf besar/kecil diabaikan). */
export function matchesQuery(q: string, ...texts: (string | number | null | undefined)[]): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = texts
    .filter((t) => t != null)
    .join(' ')
    .toLowerCase()
  return words.every((w) => hay.includes(w))
}

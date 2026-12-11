'use client'

import { Search, X } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { tr } from '@/lib/i18n'

/** Kata cari halaman Dispatch di ?q= (ikut saat pindah tab Papan/Setting fleet dan saat dibagikan). */
export function useSearchQuery(): [string, (v: string) => void] {
  const params = useSearchParams()
  // state lokal supaya ketikan tidak menunggu router; URL diganti lewat history (disinkronkan Next.js)
  const urlQ = params.get('q') ?? ''
  const [q, setQ] = useState(urlQ)
  // ?q= baru dari luar (Cari cepat saat Dispatch sudah terbuka); ketikan sendiri (spasi ujung) tidak ditimpa
  useEffect(() => setQ((cur) => (cur.trim() === urlQ.trim() ? cur : urlQ)), [urlQ])
  const set = (v: string) => {
    setQ(v)
    const p = new URLSearchParams(window.location.search)
    if (v.trim()) p.set('q', v)
    else p.delete('q')
    const s = p.toString()
    window.history.replaceState(null, '', s ? `?${s}` : window.location.pathname)
  }
  return [q, set]
}

export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (v: string) => void
  label: string
}) {
  return (
    <div className="relative w-full sm:w-72">
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className="h-8 w-full rounded-control border border-line bg-surface-2 pr-8 pl-8 text-dense text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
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

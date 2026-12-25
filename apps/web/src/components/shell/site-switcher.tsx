'use client'

import { SearchSelect } from '@/components/ui/search-select'
import { tr } from '@/lib/i18n'
import { switchTarget } from '@/lib/site-switch'

/** Nama site di bar atas, jadi pilihan kalau akun ini punya lebih dari satu site. */
export function SiteSwitcher({ siteId, sites }: { siteId: string; sites: { id: string; name: string }[] }) {
  if (sites.length < 2) return <span className="truncate text-ui text-ink-2">{sites[0]?.name}</span>
  return (
    <SearchSelect
      aria-label={tr('Pilih site')}
      value={siteId}
      options={sites.map((s) => ({ value: s.id, label: s.name }))}
      // muat ulang penuh: data site lama tidak tertinggal di memori. Halaman dengan useUnsavedGuard (Hak akses, Pengaturan)
      // ditanyakan browser dulu
      onChange={(id) => {
        if (id !== siteId) window.location.assign(switchTarget(id, window.location.pathname))
      }}
      className="h-8 w-auto min-w-28 max-w-64"
    />
  )
}

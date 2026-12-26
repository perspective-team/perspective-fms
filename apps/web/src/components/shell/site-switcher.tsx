'use client'

import { SiteLoading } from '@/components/shell/site-loading'
import { SearchSelect } from '@/components/ui/search-select'
import { tr } from '@/lib/i18n'
import { switchTarget } from '@/lib/site-switch'
import { useLeaving } from '@/lib/use-leaving'

/** Nama site di bar atas, jadi pilihan kalau akun ini punya lebih dari satu site. */
export function SiteSwitcher({ siteId, sites }: { siteId: string; sites: { id: string; name: string }[] }) {
  const [leaving, setLeaving] = useLeaving()
  if (sites.length < 2) return <span className="truncate text-ui text-ink-2">{sites[0]?.name}</span>
  return (
    <>
      <SearchSelect
        aria-label={tr('Pilih site')}
        value={siteId}
        options={sites.map((s) => ({ value: s.id, label: s.name }))}
        // muat ulang penuh: data site lama tidak tertinggal di memori. Halaman dengan useUnsavedGuard (Hak akses, Pengaturan)
        // ditanyakan browser dulu, dan selama itu layar pindah belum tampil: jawabannya bisa "tetap di sini"
        onChange={(id) => {
          if (id === siteId) return
          const name = sites.find((s) => s.id === id)?.name ?? id
          window.addEventListener('beforeunload', (e) => !e.defaultPrevented && setLeaving(name), {
            once: true,
          })
          window.location.assign(switchTarget(id, window.location.pathname))
        }}
        className="h-8 w-auto min-w-28 max-w-64"
      />
      {leaving ? <SiteLoading title={tr('Pindah ke {0}', leaving)} /> : null}
    </>
  )
}

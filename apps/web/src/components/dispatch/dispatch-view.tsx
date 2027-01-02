'use client'

import { FileSpreadsheet } from 'lucide-react'
import type { Route } from 'next'
import { useSearchParams } from 'next/navigation'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { useReadOnly } from '@/lib/read-only'
import { useSitePath, useSitePathname, useSiteRouter } from '@/lib/site-router'
import { cn } from '@/lib/utils'
import { DispatchBoard } from './dispatch-board'
import { FleetSetting } from './fleet-setting'

type Tab = 'board' | 'setting'

/** Halaman Dispatch: tab Papan (pindah truk, perintah) dan Setting fleet (buat/ubah fleet). */
export function DispatchView() {
  const params = useSearchParams()
  const readOnly = useReadOnly()
  const router = useSiteRouter()
  const pathname = useSitePathname()
  const path = useSitePath()
  const tab: Tab = params.get('tab') === 'setting' ? 'setting' : 'board'
  const setTab = (t: Tab) => {
    const p = new URLSearchParams(params.toString())
    if (t === 'board') p.delete('tab')
    else p.set('tab', 'setting')
    const q = p.toString()
    router.replace((q ? `${pathname}?${q}` : pathname) as Route, { scroll: false })
  }
  // kata cari tab yang terbuka (`useSearchQuery` menyimpannya di ?q=)
  const exportQuery = new URLSearchParams({ format: 'xlsx', q: (params.get('q') ?? '').trim().slice(0, 100) })
  const tabs: { key: Tab; label: string }[] = [
    { key: 'board', label: tr('Papan') },
    { key: 'setting', label: tr('Setting fleet') },
  ]

  return (
    <PageBody className="gap-4">
      <PageHeader
        title="Dispatch"
        description={
          readOnly
            ? undefined
            : tab === 'board'
              ? tr(
                  'Geser kartu truk ke fleet lain untuk memindahkan. Perintah langsung muncul di tablet operator.',
                )
              : tr('Buat dan ubah fleet. Rute dan angka perencanaan dihitung otomatis dari jaringan jalan.')
        }
        actions={
          <Button asChild variant="outline">
            <a
              href={
                tab === 'board'
                  ? path(`/api/dispatch/board?${exportQuery}`)
                  : path(`/api/fleets/setting?${exportQuery}`)
              }
              download
            >
              <FileSpreadsheet aria-hidden /> Export Excel
            </a>
          </Button>
        }
      />
      <div role="tablist" aria-label={tr('Tampilan dispatch')} className="flex gap-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'h-8 rounded-control border px-3 text-dense',
              tab === t.key
                ? 'border-accent-line/60 bg-surface-3 text-ink'
                : 'border-line text-ink-2 hover:bg-surface-2',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'board' ? <DispatchBoard /> : <FleetSetting />}
    </PageBody>
  )
}

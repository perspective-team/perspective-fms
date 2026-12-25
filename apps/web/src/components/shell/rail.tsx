'use client'

import { fmtNumber } from '@fms/domain'
import { ACCESS_GROUPS, type AccessKey } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { SiteLink as Link } from '@/components/site-link'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useEventRefetch } from '@/lib/live/event-refetch'
import { useLive } from '@/lib/live/store'
import { GROUP_LABEL, type MenuItem, menuForPath, menuKeyOf } from '@/lib/nav'
import { useSitePathname } from '@/lib/site-router'
import { cn } from '@/lib/utils'
import { MENU_ICONS } from './menu-icons'

/** Menu yang tampil sebagai tab Pengaturan, bukan baris rail sendiri. */
const SETTINGS_TAB_KEYS = new Set<AccessKey>(['shifts', 'access', 'activity'])

/**
 * Angka badge merah di rail: chat operator belum dibaca, alert terbuka, breakdown belum selesai.
 * Dimuat ulang cuma saat event SSE masuk. Kunci anak (`[..., 'badge']`) ikut invalidasi halaman Komunikasi &
 * Breakdown, tapi cache-nya terpisah: data rail tidak boleh masuk ke halaman yang sedang hydrate (mismatch SSR).
 */
function useRailBadges(keys: Set<AccessKey>): Partial<Record<AccessKey, number>> {
  const qc = useQueryClient()
  const openAlerts = useLive((s) => s.openAlerts)
  const convs = useQuery({
    queryKey: ['conversations', 'badge'],
    queryFn: () => api<{ kind: string; unread: number }[]>('/api/conversations'),
    enabled: keys.has('chat'),
  })
  const breakdowns = useQuery({
    queryKey: ['breakdowns', 'badge'],
    queryFn: () => api<{ items: { status: string }[] }>('/api/breakdowns'),
    enabled: keys.has('maintenance'),
  })
  // prefix juga mencakup daftar Komunikasi dan papan Breakdown, jadi halaman itu tidak invalidasi sendiri
  useEventRefetch('fms:message', () => void qc.invalidateQueries({ queryKey: ['conversations'] }))
  useEventRefetch('fms:breakdown', () => void qc.invalidateQueries({ queryKey: ['breakdowns'] }))
  return {
    alerts: openAlerts,
    chat: convs.data?.reduce((n, c) => n + (c.kind === 'unit' ? c.unread : 0), 0),
    maintenance: breakdowns.data?.items.filter((b) => b.status !== 'resolved').length,
  }
}

type RailMode = 'auto' | 'open' | 'closed'
const RAIL_KEY = 'fms.rail'
const WIDE_QUERY = '(min-width: 1600px)'

function useWideScreen() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE_QUERY)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  )
}

/**
 * Rail navigasi kiri: 72 px (ikon + label pendek) atau 200 px (label lengkap).
 * Default otomatis lebar di layar >= 1600 px; tombol di bawah menyimpan pilihan per browser.
 */
export function Rail({ items: all }: { items: MenuItem[] }) {
  const pathname = useSitePathname()
  // Jam shift & Hak akses jadi tab di Pengaturan (settings-tabs.tsx) kalau role boleh membuka Pengaturan
  const grouped = all.some((i) => i.key === 'settings')
  const allKeys = all.map((i) => i.key)
  const items = all.filter(
    (i) => menuKeyOf(i.key, allKeys) === i.key && !(grouped && SETTINGS_TAB_KEYS.has(i.key)),
  )
  const wideScreen = useWideScreen()
  const [mode, setMode] = useState<RailMode>('auto')
  useEffect(() => {
    try {
      const saved = localStorage.getItem(RAIL_KEY)
      if (saved === 'open' || saved === 'closed') setMode(saved)
    } catch {}
  }, [])
  const wide = mode === 'open' || (mode === 'auto' && wideScreen)
  const toggle = () => {
    const next: RailMode = wide ? 'closed' : 'open'
    setMode(next)
    try {
      localStorage.setItem(RAIL_KEY, next)
    } catch {}
  }
  const ToggleIcon = wide ? PanelLeftClose : PanelLeftOpen

  const badges = useRailBadges(new Set(items.map((i) => i.key)))
  const pathKey = menuForPath(pathname)?.key
  const active =
    grouped && pathKey && SETTINGS_TAB_KEYS.has(pathKey) ? 'settings' : pathKey && menuKeyOf(pathKey, allKeys)
  const groups = ACCESS_GROUPS.map((g) => ({ g, list: items.filter((i) => i.group === g) })).filter(
    (x) => x.list.length > 0,
  )

  return (
    <nav
      aria-label={tr('Menu utama')}
      data-rail={mode}
      className="flex w-[72px] shrink-0 flex-col print:hidden gap-4 overflow-y-auto border-r border-line bg-surface-1 py-3 transition-[width] duration-200 rail-wide:w-[200px]"
    >
      {groups.map(({ g, list }) => (
        <div key={g} className="flex flex-col gap-0.5 px-2">
          <p className="hidden px-2 pb-1 text-label text-ink-3 rail-wide:block">{GROUP_LABEL[g]}</p>
          {list.map((item) => {
            const Icon = MENU_ICONS[item.key]
            const isActive = item.key === active
            const badge = badges[item.key] ?? 0
            return (
              <Tooltip key={item.key}>
                <TooltipTrigger asChild>
                  <Link
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'group relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-control px-1 py-1.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink',
                      'rail-wide:min-h-9 rail-wide:flex-row rail-wide:justify-start rail-wide:gap-3 rail-wide:px-2.5',
                      isActive && 'bg-surface-3 text-ink',
                    )}
                  >
                    {isActive ? (
                      <span
                        aria-hidden
                        className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent"
                      />
                    ) : null}
                    <Icon className="size-[18px] shrink-0" aria-hidden />
                    <span className="stretch-dense text-center text-label rail-wide:hidden">
                      {item.short}
                    </span>
                    <span className="hidden text-ui rail-wide:inline">{item.label}</span>
                    {badge > 0 ? (
                      <span className="tabular absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-badge px-1 text-[11px] leading-none font-semibold text-badge-ink rail-wide:static rail-wide:ml-auto">
                        {fmtNumber(badge)}
                        <span className="sr-only"> {tr('baru')}</span>
                      </span>
                    ) : null}
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right" className="flex max-w-60 flex-col items-start gap-0.5">
                  <span className="font-semibold">{item.label}</span>
                  <span>{item.description}</span>
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      ))}
      <div className="mt-auto px-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={wide}
          aria-label={wide ? tr('Ciutkan menu') : tr('Lebarkan menu')}
          title={wide ? tr('Ciutkan menu') : tr('Lebarkan menu')}
          className="flex min-h-9 w-full items-center justify-center gap-3 rounded-control px-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink rail-wide:justify-start rail-wide:px-2.5"
        >
          <ToggleIcon className="size-[18px] shrink-0" aria-hidden />
          <span className="hidden text-ui rail-wide:inline">{tr('Ciutkan')}</span>
        </button>
      </div>
    </nav>
  )
}

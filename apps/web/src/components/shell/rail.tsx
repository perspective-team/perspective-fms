'use client'

import { fmtNumber } from '@fms/domain'
import { ACCESS_GROUPS, type AccessKey } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, type LucideIcon, MapPinned, PanelLeftClose, PanelLeftOpen, Tv, Users } from 'lucide-react'
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { SiteLink as Link } from '@/components/site-link'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useEventRefetch } from '@/lib/live/event-refetch'
import { useLive } from '@/lib/live/store'
import { GROUP_LABEL, type MenuItem, menuForPath, menuKeyOf } from '@/lib/nav'
import { useSitePathname } from '@/lib/site-router'
import { cn } from '@/lib/utils'
import type { AccountLinks } from '@/server/auth/session'
import { MENU_ICONS } from './menu-icons'

/** Menu yang tampil sebagai tab Pengaturan, bukan baris rail sendiri. */
const SETTINGS_TAB_KEYS = new Set<AccessKey>(['shifts', 'access', 'activity'])

/**
 * Angka badge merah di rail: chat operator belum dibaca, alert terbuka, breakdown belum selesai, P2H menunggu.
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
  const p2h = useQuery({
    queryKey: ['p2h', 'badge'],
    queryFn: () => api<unknown[]>('/api/p2h'),
    enabled: keys.has('p2h'),
  })
  const refreshP2h = () => void qc.invalidateQueries({ queryKey: ['p2h'] })
  useEventRefetch('fms:p2h', refreshP2h)
  // operator keluar sebelum P2H-nya diputuskan: antreannya berkurang
  useEventRefetch('fms:operator', refreshP2h)
  // prefix juga mencakup daftar Komunikasi dan papan Breakdown, jadi halaman itu tidak invalidasi sendiri
  useEventRefetch('fms:message', () => void qc.invalidateQueries({ queryKey: ['conversations'] }))
  useEventRefetch('fms:breakdown', () => void qc.invalidateQueries({ queryKey: ['breakdowns'] }))
  return {
    alerts: openAlerts,
    chat: convs.data?.reduce((n, c) => n + (c.kind === 'unit' ? c.unread : 0), 0),
    maintenance: breakdowns.data?.items.filter((b) => b.status !== 'resolved').length,
    p2h: p2h.data?.length,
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
function RailFrame({ children }: { children: ReactNode }) {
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

  return (
    <nav
      aria-label={tr('Menu utama')}
      data-rail={mode}
      className="flex w-[72px] shrink-0 flex-col print:hidden gap-4 overflow-y-auto border-r border-line bg-surface-1 py-3 transition-[width] duration-200 rail-wide:w-[200px]"
    >
      {children}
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

/** Satu baris rail. `link`: SiteLink di dalam site, `a` untuk halaman lintas site (muat ulang penuh). */
function RailItem({
  link: Anchor,
  href,
  icon: Icon,
  label,
  short,
  description,
  active,
  badge = 0,
}: {
  link: typeof Link | 'a'
  href: MenuItem['href']
  icon: LucideIcon
  label: string
  short: string
  description: string
  active: boolean
  badge?: number
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Anchor
          href={href}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'group relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-control px-1 py-1.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink',
            'rail-wide:min-h-9 rail-wide:flex-row rail-wide:justify-start rail-wide:gap-3 rail-wide:px-2.5',
            active && 'bg-surface-3 text-ink',
          )}
        >
          {active ? (
            <span aria-hidden className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" />
          ) : null}
          <Icon className="size-[18px] shrink-0" aria-hidden />
          <span className="stretch-dense text-center text-label rail-wide:hidden">{short}</span>
          <span className="hidden text-ui rail-wide:inline">{label}</span>
          {badge > 0 ? (
            <span className="tabular absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-badge px-1 text-[11px] leading-none font-semibold text-badge-ink rail-wide:static rail-wide:ml-auto">
              {fmtNumber(badge)}
              <span className="sr-only"> {tr('baru')}</span>
            </span>
          ) : null}
        </Anchor>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex max-w-60 flex-col items-start gap-0.5">
        <span className="font-semibold">{label}</span>
        <span>{description}</span>
      </TooltipContent>
    </Tooltip>
  )
}

function UsersItem({ active = false }: { active?: boolean }) {
  return (
    <RailItem
      link="a"
      href="/users"
      icon={Users}
      label={tr('Pengguna|judul')}
      short={tr('Pengguna|judul')}
      description={tr('Akun control room dan akses tiap site.')}
      active={active}
    />
  )
}

/** Rail halaman lintas site (`/sites`, `/users`). */
export function CoreRail({ links }: { links: AccountLinks }) {
  const pathname = useSitePathname()
  return (
    <RailFrame>
      <div className="flex flex-col gap-0.5 px-2">
        {links.sites ? (
          <RailItem
            link="a"
            href="/sites"
            icon={MapPinned}
            label={tr('Semua site')}
            short={tr('Semua site')}
            description={tr('Kondisi shift berjalan di tiap site yang bisa kamu buka.')}
            active={pathname === '/sites'}
          />
        ) : (
          <RailItem
            link="a"
            href="/"
            icon={ArrowLeft}
            label={tr('Kembali ke site')}
            short={tr('Kembali')}
            description={tr('Buka control room site kamu.')}
            active={false}
          />
        )}
        {links.sites ? (
          <RailItem
            link="a"
            href="/tv"
            icon={Tv}
            label={tr('Sites overview')}
            short={tr('Sites overview')}
            description={tr('Semua site di satu layar besar, untuk TV control room.')}
            active={false}
          />
        ) : null}
        {links.users ? <UsersItem active={pathname === '/users'} /> : null}
      </div>
    </RailFrame>
  )
}

export function Rail({ items: all, users }: { items: MenuItem[]; users: boolean }) {
  const pathname = useSitePathname()
  // Jam shift & Hak akses jadi tab di Pengaturan (settings-tabs.tsx) kalau role boleh membuka Pengaturan
  const grouped = all.some((i) => i.key === 'settings')
  const allKeys = all.map((i) => i.key)
  const items = all.filter(
    (i) => menuKeyOf(i.key, allKeys) === i.key && !(grouped && SETTINGS_TAB_KEYS.has(i.key)),
  )
  const badges = useRailBadges(new Set(items.map((i) => i.key)))
  const pathKey = menuForPath(pathname)?.key
  const active =
    grouped && pathKey && SETTINGS_TAB_KEYS.has(pathKey) ? 'settings' : pathKey && menuKeyOf(pathKey, allKeys)
  const groups = ACCESS_GROUPS.map((g) => ({ g, list: items.filter((i) => i.group === g) })).filter(
    (x) => x.list.length > 0 || (x.g === 'system' && users),
  )

  return (
    <RailFrame>
      {groups.map(({ g, list }) => (
        <div key={g} className="flex flex-col gap-0.5 px-2">
          <p className="hidden px-2 pb-1 text-label text-ink-3 rail-wide:block">{GROUP_LABEL[g]}</p>
          {list.map((item) => {
            return (
              <RailItem
                key={item.key}
                link={Link}
                href={item.href}
                icon={MENU_ICONS[item.key]}
                label={item.label}
                short={item.short}
                description={item.description}
                active={item.key === active}
                badge={badges[item.key]}
              />
            )
          })}
          {g === 'system' && users ? <UsersItem /> : null}
        </div>
      ))}
    </RailFrame>
  )
}

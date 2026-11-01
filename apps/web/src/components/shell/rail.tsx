'use client'

import {
  ArrowLeftRight,
  Bell,
  Cctv,
  ChartColumn,
  Database,
  FileSpreadsheet,
  Fuel,
  Gauge,
  History,
  type LucideIcon,
  Map as MapIcon,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Route as RouteIcon,
  Settings,
  ShieldAlert,
  Wrench,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { localized, tr } from '@/lib/i18n'
import { type MenuItem, type MenuKey, menuForPath } from '@/lib/nav'
import { cn } from '@/lib/utils'

const ICONS: Record<MenuKey, LucideIcon> = {
  live: MapIcon,
  overview: Gauge,
  dispatch: ArrowLeftRight,
  geofences: RouteIcon,
  alerts: Bell,
  chat: MessageSquare,
  production: ChartColumn,
  fuel: Fuel,
  safety: ShieldAlert,
  maintenance: Wrench,
  playback: History,
  cameras: Cctv,
  reports: FileSpreadsheet,
  master: Database,
  settings: Settings,
}

const GROUP_LABEL: Record<MenuItem['group'], string> = localized(
  localized(
    localized({
      monitoring: 'Monitoring',
      controlling: 'Controlling',
      reporting: 'Reporting',
      system: 'Sistem',
    }),
  ),
)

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
export function Rail({ items }: { items: MenuItem[] }) {
  const pathname = usePathname()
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

  const active = menuForPath(pathname)?.key
  const groups = (['monitoring', 'controlling', 'reporting', 'system'] as const)
    .map((g) => ({ g, list: items.filter((i) => i.group === g) }))
    .filter((x) => x.list.length > 0)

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
            const Icon = ICONS[item.key]
            const isActive = item.key === active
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
                  </Link>
                </TooltipTrigger>
                {wide ? null : <TooltipContent side="right">{item.label}</TooltipContent>}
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

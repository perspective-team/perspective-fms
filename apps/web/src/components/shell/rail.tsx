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
  Route as RouteIcon,
  Settings,
  ShieldAlert,
  Wrench,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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

const GROUP_LABEL: Record<MenuItem['group'], string> = {
  monitoring: 'Monitoring',
  controlling: 'Controlling',
  reporting: 'Reporting',
  system: 'Sistem',
}

/** Rail navigasi kiri: 72 px (ikon + label pendek), 200 px di layar >= 1600 px. */
export function Rail({ items }: { items: MenuItem[] }) {
  const pathname = usePathname()
  const active = menuForPath(pathname)?.key
  const groups = (['monitoring', 'controlling', 'reporting', 'system'] as const)
    .map((g) => ({ g, list: items.filter((i) => i.group === g) }))
    .filter((x) => x.list.length > 0)

  return (
    <nav
      aria-label="Menu utama"
      className="flex w-[72px] shrink-0 flex-col print:hidden gap-4 overflow-y-auto border-r border-line bg-surface-1 py-3 min-[1600px]:w-[200px]"
    >
      {groups.map(({ g, list }) => (
        <div key={g} className="flex flex-col gap-0.5 px-2">
          <p className="hidden px-2 pb-1 text-label text-ink-3 min-[1600px]:block">{GROUP_LABEL[g]}</p>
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
                      'min-[1600px]:min-h-9 min-[1600px]:flex-row min-[1600px]:justify-start min-[1600px]:gap-3 min-[1600px]:px-2.5',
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
                    <span className="stretch-dense text-center text-label min-[1600px]:hidden">
                      {item.short}
                    </span>
                    <span className="hidden text-ui min-[1600px]:inline">{item.label}</span>
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right" className="min-[1600px]:hidden">
                  {item.label}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

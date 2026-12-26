'use client'

import { fmtDateTime } from '@fms/domain'
import { ChevronDown, LogOut, MapPinned, Users } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { leavePage } from '@/lib/leave-guard'
import type { AccountLinks } from '@/server/auth/session'

/** Menu akun di kedua bar atas (di dalam site dan di halaman lintas site). */
export function AccountMenu({
  name,
  detail,
  links,
}: {
  name: string
  /** baris kedua: nama role, atau username di halaman lintas site */
  detail: string
  links: AccountLinks
}) {
  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => null)
    // muat ulang penuh: data user ini tidak tertinggal di memori
    window.location.assign('/login')
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="ml-1 flex h-9 items-center gap-2 rounded-control px-2 text-ui text-ink hover:bg-surface-2">
        <span className="flex size-7 items-center justify-center rounded-full bg-surface-3 text-label font-semibold">
          {name
            .split(' ')
            .slice(0, 2)
            .map((p) => p[0])
            .join('')}
        </span>
        <span className="hidden xl:inline">{name.split(' ')[0]}</span>
        <ChevronDown className="size-4 text-ink-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-ui text-ink">{name}</span>
          <span className="text-label font-normal text-ink-2">{detail}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* muat ulang penuh: halaman ini di luar site, data site tidak ikut terbawa */}
        {links.sites ? (
          <DropdownMenuItem asChild>
            <a href="/sites">
              <MapPinned className="size-4" aria-hidden />
              {tr('Semua site')}
            </a>
          </DropdownMenuItem>
        ) : null}
        {links.users ? (
          <DropdownMenuItem asChild>
            <a href="/users">
              <Users className="size-4" aria-hidden />
              {tr('Pengguna|judul')}
            </a>
          </DropdownMenuItem>
        ) : null}
        {links.sites || links.users ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onSelect={() => leavePage(() => void logout())}>
          <LogOut className="size-4" aria-hidden />
          {tr('Keluar')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <AppVersion />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Versi build (commit pendek + waktu build), supaya bisa dicek apakah server sudah memakai versi terbaru. */
function AppVersion() {
  const v = process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev'
  const at = process.env.NEXT_PUBLIC_BUILD_TIME
  const built = at && !Number.isNaN(Date.parse(at)) ? fmtDateTime(at) : null
  return (
    <p className="tabular flex flex-col gap-0.5 px-2 py-1.5 text-label text-ink-3">
      <span>{tr('Versi {0}', v.slice(0, 7))}</span>
      {built ? <span>{tr('Build {0}', built)}</span> : null}
    </p>
  )
}

'use client'

import { fmtDateTime, fmtNumber, fmtTimeSec, shiftAt, shiftProgress, tzLabel } from '@fms/domain'
import type { AccessKey, AlertLite, Role } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Bell, ChevronDown, LogOut, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SEV } from '@/components/alerts/severity'
import { useBrand } from '@/components/brand/brand-context'
import { Wordmark } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { QuickSearch } from '@/components/shell/quick-search'
import { SiteSwitcher } from '@/components/shell/site-switcher'
import { ThemeSwitch } from '@/components/shell/theme-switch'
import { WeatherControl } from '@/components/shell/weather-control'
import { SiteLink as Link } from '@/components/site-link'
import { Skeleton } from '@/components/states/states'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/api'
import { localized, tr, trData } from '@/lib/i18n'
import { type ConnectionState, siteNow, useLive } from '@/lib/live/store'
import { ROLE_LABEL } from '@/lib/nav'
import { audioUnlocked, onUnlockChange, play, unlock } from '@/lib/sound'
import { cn } from '@/lib/utils'

const CONNECTION: Record<ConnectionState, { label: string; dot: string }> = localized(
  localized(
    localized({
      live: { label: 'Live', dot: 'bg-st-operating' },
      connecting: { label: 'Menghubungkan', dot: 'bg-st-standby' },
      reconnecting: { label: 'Menyambung ulang', dot: 'bg-st-delay' },
      offline: { label: 'Terputus', dot: 'bg-st-breakdown' },
    }),
  ),
)

function useTicker(ms: number) {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), ms)
    return () => clearInterval(id)
  }, [ms])
}

function ShiftClock() {
  useTicker(1000)
  useLive((s) => s.clock)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return <div className="h-8 w-64 shrink-0" aria-hidden />

  const now = siteNow()
  const shift = shiftAt(now)
  const progress = shiftProgress(shift, now)
  return (
    <div className="flex shrink-0 items-center gap-4 whitespace-nowrap">
      <div className="flex items-center gap-3">
        <span className="text-ui text-ink">{trData(shift.name)}</span>
        <div
          role="progressbar"
          aria-label={tr('Progres shift')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-3"
        >
          <div className="h-full bg-ink-2" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <span className="tabular text-section font-semibold text-ink">
        {fmtTimeSec(now)} <span className="text-label font-medium text-ink-2">{tzLabel()}</span>
      </span>
    </div>
  )
}

/** Lonceng navbar: 5 alert terbuka terbaru, tiap baris membuka detailnya di Alert Center. */
function AlertBell({ openAlerts }: { openAlerts: number }) {
  const [open, setOpen] = useState(false)
  const list = useQuery({
    queryKey: ['alerts', 'bell'],
    queryFn: () =>
      api<{ items: AlertLite[] }>('/api/alerts?status=open,acknowledged,in_progress&hours=24&limit=5'),
    enabled: open,
  })
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={tr('Alert terbuka: {0}', openAlerts)}
        className="relative flex size-9 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-2"
      >
        <Bell className="size-4" />
        {openAlerts > 0 ? (
          <span className="tabular absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-badge px-1 text-center text-[11px] leading-4 font-semibold text-badge-ink">
            {fmtNumber(openAlerts)}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="text-ui text-ink">{tr('Alert terbuka')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {list.isPending ? (
          <div className="flex flex-col gap-2 p-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : list.isError ? (
          <p className="px-2 py-3 text-dense text-ink-2">
            {tr('Gagal memuat alert. Buka Alert Center untuk mencoba lagi.')}
          </p>
        ) : list.data.items.length === 0 ? (
          <p className="px-2 py-3 text-dense text-ink-2">{tr('Tidak ada alert terbuka')}</p>
        ) : (
          list.data.items.map((a) => (
            <DropdownMenuItem key={a.id} asChild>
              <Link href={`/alerts?id=${a.id}`} className="flex items-start gap-2">
                <span
                  aria-hidden
                  className={cn('mt-1.5 size-2 shrink-0 rounded-full', SEV[a.severity].dot)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-dense text-ink">{a.title}</span>
                  <span className="tabular text-label text-ink-2">
                    {SEV[a.severity].label}, {fmtTimeSec(new Date(a.createdAt))}
                  </span>
                </span>
              </Link>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/alerts" className="justify-center text-dense font-medium">
            {tr('Buka Alert Center')}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Divider() {
  return <span aria-hidden className="h-5 w-px shrink-0 bg-line" />
}

export function TopBar({
  user,
  siteId,
  sites,
  canSetWeather,
  menuKeys,
}: {
  user: { name: string; role: Role }
  siteId: string
  /** site yang boleh dibuka akun ini */
  sites: { id: string; name: string }[]
  canSetWeather: boolean
  /** menu yang boleh dibuka role ini, menentukan grup hasil Cari cepat */
  menuKeys: AccessKey[]
}) {
  const brand = useBrand()
  const connection = useLive((s) => s.connection)
  const openAlerts = useLive((s) => s.openAlerts)
  const muted = useLive((s) => s.muted)
  const setMuted = useLive((s) => s.setMuted)
  const [unlocked, setUnlocked] = useState(false)
  useEffect(() => {
    setUnlocked(audioUnlocked())
    return onUnlockChange(() => setUnlocked(audioUnlocked()))
  }, [])
  const C = CONNECTION[connection]

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => null)
    // muat ulang penuh: data user ini tidak tertinggal di memori
    window.location.assign('/login')
  }

  return (
    <header className="flex h-[52px] shrink-0 print:hidden items-center gap-4 border-b border-line bg-surface-1 pr-3 pl-4">
      <Link
        href="/"
        className="shrink-0 rounded-control"
        aria-label={tr('{0}, ke halaman utama', brand.name)}
      >
        <Wordmark />
      </Link>
      <Divider />
      <SiteSwitcher siteId={siteId} sites={sites} />
      <Divider />
      <ShiftClock />

      <div className="ml-auto flex items-center gap-1">
        <QuickSearch menuKeys={menuKeys} />
        <WeatherControl canEdit={canSetWeather} />
        <span className="flex items-center gap-2 px-2 text-ui text-ink-2" aria-live="polite">
          <span
            aria-hidden
            className={cn('size-2 rounded-full', C.dot, connection === 'live' && 'animate-pulse')}
          />
          {C.label}
        </span>
        {unlocked ? (
          <button
            type="button"
            onClick={() => setMuted(!muted)}
            aria-pressed={muted}
            aria-label={muted ? tr('Nyalakan suara alert') : tr('Bisukan suara alert')}
            className="flex size-9 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        ) : (
          <button
            type="button"
            // bunyi pendek sebagai tanda suara sudah aktif
            onClick={() => void unlock().then((ok) => ok && play('message'))}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-accent-line/50 whitespace-nowrap px-2.5 text-dense text-ink hover:bg-surface-2"
          >
            <Volume2 className="size-4 text-accent-text" aria-hidden /> {tr('Aktifkan suara')}
          </button>
        )}
        <AlertBell openAlerts={openAlerts} />
        <ThemeSwitch />
        <LanguageSwitch className="hidden md:inline-flex" />
        <DropdownMenu>
          <DropdownMenuTrigger className="ml-1 flex h-9 items-center gap-2 rounded-control px-2 text-ui text-ink hover:bg-surface-2">
            <span className="flex size-7 items-center justify-center rounded-full bg-surface-3 text-label font-semibold">
              {user.name
                .split(' ')
                .slice(0, 2)
                .map((p) => p[0])
                .join('')}
            </span>
            <span className="hidden xl:inline">{user.name.split(' ')[0]}</span>
            <ChevronDown className="size-4 text-ink-3" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              <span className="text-ui text-ink">{user.name}</span>
              <span className="text-label font-normal text-ink-2">{ROLE_LABEL[user.role]}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void logout()}>
              <LogOut className="size-4" aria-hidden />
              {tr('Keluar')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <AppVersion />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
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

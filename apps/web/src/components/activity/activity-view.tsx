'use client'

import { fmtNumber } from '@fms/domain'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  FileSpreadsheet,
  LogIn,
  type LucideIcon,
  PencilLine,
  RotateCw,
  ScrollText,
  Search,
  ShieldX,
  TabletSmartphone,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ACTIVITY_FILTERS, type ActivityData, type ActivityFilter, FILTER_LABEL } from '@/lib/activity'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { ActivityTable } from './activity-table'

const PAGE = 100
const ALL_USERS = '__all'

type Card = {
  filter: ActivityFilter
  icon: LucideIcon
  iconClass: string
  label: string
  value: number
  sub: string
}

export function ActivityView({ nav }: { nav?: React.ReactNode }) {
  const [period, setPeriod] = useState<PeriodPreset>('today')
  const [kind, setKind] = useState<ActivityFilter>('all')
  const [user, setUser] = useState('')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)

  // cari ke server setelah berhenti mengetik, bukan tiap huruf
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(t)
  }, [text])
  // filter berubah: mulai lagi dari 100 baris pertama
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset saat filter berubah
  useEffect(() => setLimit(PAGE), [period, kind, user, q])

  const params = new URLSearchParams({ period, kind })
  if (user) params.set('user', user)
  if (q) params.set('q', q)
  const query = useQuery({
    queryKey: ['activity', period, kind, user, q, limit],
    queryFn: () => api<ActivityData>(`/api/activity?${params}&limit=${limit}`),
    placeholderData: keepPreviousData,
  })
  const d = query.data
  const filtered = kind !== 'all' || user !== '' || q !== ''
  const clearAll = () => {
    setKind('all')
    setUser('')
    setText('')
    setQ('')
  }

  const cards: Card[] = d
    ? [
        {
          filter: 'auth',
          icon: LogIn,
          iconClass: 'text-st-operating',
          label: tr('Login berhasil'),
          value: d.summary.logins,
          sub: tr('Masuk ke control room'),
        },
        {
          filter: 'failed',
          icon: ShieldX,
          iconClass: d.summary.failed > 0 ? 'text-st-breakdown' : 'text-ink-3',
          label: tr('Login gagal'),
          value: d.summary.failed,
          sub: tr('Password salah, akun tidak ada, atau diblokir'),
        },
        {
          filter: 'auth',
          icon: Users,
          iconClass: 'text-ink-2',
          label: tr('Pengguna aktif'),
          value: d.summary.users,
          sub: tr('Akun berbeda yang login'),
        },
        {
          filter: 'change',
          icon: PencilLine,
          iconClass: 'text-st-info',
          label: tr('Perubahan data'),
          value: d.summary.changes,
          sub: tr('Master data, site, pengaturan, hak akses'),
        },
        {
          filter: 'tablet',
          icon: TabletSmartphone,
          iconClass: 'text-st-standby',
          label: tr('Login tablet'),
          value: d.summary.tablet,
          sub: tr('Operator masuk ke unit'),
        },
      ]
    : []

  return (
    <PageBody className="gap-4">
      <PageHeader
        title={tr('Log aktivitas')}
        description={tr(
          'Siapa masuk ke control room dan tablet, kapan, dari mana, dan data apa yang diubah. Hanya developer yang bisa membuka halaman ini.',
        )}
        actions={
          <>
            <Button variant="secondary" onClick={() => void query.refetch()} disabled={query.isFetching}>
              <RotateCw className={cn(query.isFetching && 'animate-spin motion-reduce:animate-none')} />
              {tr('Muat ulang')}
            </Button>
            <Button asChild>
              <a href={`/api/activity?${params}&format=xlsx`} download>
                <FileSpreadsheet /> Export Excel
              </a>
            </Button>
          </>
        }
      />
      {nav}

      <div className="flex flex-wrap items-center gap-3">
        <PeriodFilter value={period} onChange={setPeriod} />
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">{tr('Jenis aktivitas')}</legend>
          {ACTIVITY_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={kind === f}
              onClick={() => setKind(f)}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                kind === f
                  ? 'border-accent-line/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {FILTER_LABEL[f]}
            </button>
          ))}
        </fieldset>
        <Select value={user || ALL_USERS} onValueChange={(v) => setUser(v === ALL_USERS ? '' : v)}>
          <SelectTrigger
            size="sm"
            aria-label={tr('Pengguna')}
            className="w-56 rounded-control bg-surface-2 text-dense text-ink [&>span]:truncate"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-line">
            <SelectItem value={ALL_USERS} className="text-dense">
              {tr('Semua pengguna')}
            </SelectItem>
            {d?.users.map((u) => (
              <SelectItem key={u.id} value={u.id} className="text-dense">
                {u.name} ({u.id})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative ml-auto w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tr('Cari nama, username, IP, atau kode')}
            aria-label={tr('Cari nama, username, IP, atau kode')}
            className="h-8 w-full rounded-control border border-line bg-surface-2 pr-8 pl-8 text-dense text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {text ? (
            <button
              type="button"
              onClick={() => setText('')}
              aria-label={tr('Hapus pencarian')}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {query.isPending ? (
        <LoadingRows rows={10} />
      ) : query.isError ? (
        <ErrorState
          title={tr('Log aktivitas belum bisa dimuat')}
          message={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : d ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {cards.map((c) => {
              const Icon = c.icon
              return (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => setKind(c.filter)}
                  aria-label={tr(
                    '{0}: {1}. Tampilkan {2}',
                    c.label,
                    fmtNumber(c.value),
                    FILTER_LABEL[c.filter],
                  )}
                  className="flex flex-col items-start gap-1 rounded-control border border-line bg-surface-1 p-3 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="flex items-center gap-1.5 text-dense text-ink-2">
                    <Icon className={cn('size-4 shrink-0', c.iconClass)} aria-hidden />
                    {c.label}
                  </span>
                  <span className="stretch-condensed tabular text-kpi font-semibold text-ink">
                    {fmtNumber(c.value)}
                  </span>
                  <span className="text-label text-ink-3">{c.sub}</span>
                </button>
              )
            })}
          </div>

          {d.items.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={Search}
                title={tr('Tidak ada aktivitas yang cocok')}
                description={tr(
                  'Filter dan kata cari tidak cocok dengan aktivitas mana pun di {0}.',
                  d.periodLabel,
                )}
                action={
                  <Button variant="secondary" size="sm" onClick={clearAll}>
                    {tr('Hapus filter')}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={ScrollText}
                title={tr('Belum ada aktivitas')}
                description={tr(
                  'Belum ada yang login atau mengubah data di {0}. Pilih periode lebih panjang.',
                  d.periodLabel,
                )}
              />
            )
          ) : (
            <>
              <ActivityTable items={d.items} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="tabular text-label text-ink-3" aria-live="polite">
                  {tr(
                    'Menampilkan {0} dari {1} aktivitas, {2}',
                    fmtNumber(d.items.length),
                    fmtNumber(d.total),
                    d.periodLabel,
                  )}
                </p>
                {d.total > d.items.length ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={query.isFetching}
                    onClick={() => setLimit((n) => n + PAGE)}
                  >
                    {tr('Muat {0} lagi', fmtNumber(Math.min(PAGE, d.total - d.items.length)))}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </>
      ) : null}
    </PageBody>
  )
}

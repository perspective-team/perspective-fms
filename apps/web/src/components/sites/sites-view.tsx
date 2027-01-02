'use client'

import { fmtNumber } from '@fms/domain'
import type { SiteSummary } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { MapPinned } from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge, StatusDot } from '@/components/live/status-badge'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { SiteLoading } from '@/components/shell/site-loading'
import { SitePreview } from '@/components/sites/site-preview'
import { EmptyState, ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { dataAge } from '@/lib/data-age'
import { tr } from '@/lib/i18n'
import { runningUnits } from '@/lib/status'
import { useAccountGuard } from '@/lib/use-account-guard'
import { useLeaving } from '@/lib/use-leaving'

const GRID = 'grid gap-4 md:grid-cols-2 xl:grid-cols-3'

/** Halaman awal akun yang punya lebih dari satu site. Tidak ada angka gabungan: satuan dan jam shift tiap site beda. */
export function SitesView() {
  const query = useQuery({
    queryKey: ['sites'],
    queryFn: () => api<{ sites: SiteSummary[] }>('/api/sites'),
    // berhenti selama tab tidak terlihat (bawaan TanStack Query), langsung dimuat lagi saat tab dibuka
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  })
  useAccountGuard(query.error)
  // muat ulang sesudah gagal mengosongkan `error` dan kembali `pending`: layar galatnya tetap, tidak berkedip
  const lastError = useRef('')
  if (query.error) lastError.current = query.error.message
  const [search, setSearch] = useState('')
  const sites = query.data?.sites ?? []
  const found = sites.filter((s) => matchesQuery(search, s.name, s.id))

  return (
    <PageBody className="min-h-full">
      <PageHeader
        title={tr('Semua site')}
        description={tr('Kondisi shift berjalan di tiap site yang bisa kamu buka.')}
        actions={
          sites.length > 1 ? (
            <SearchInput value={search} onChange={setSearch} placeholder={tr('Cari site')} />
          ) : null
        }
      />
      {query.isPending && !lastError.current ? (
        <div role="status" aria-busy="true" aria-label={tr('Memuat data')} className={GRID}>
          <Skeleton className="h-120" />
          <Skeleton className="h-120" />
        </div>
      ) : query.isPending || query.isError ? (
        // data lama tidak ditampilkan: lencana "Online" yang tidak diperbarui lagi menyesatkan
        <ErrorState
          title={tr('Daftar site gagal dimuat')}
          message={lastError.current}
          onRetry={() => void query.refetch()}
        />
      ) : sites.length === 0 ? (
        <EmptyState
          className="min-h-96"
          icon={MapPinned}
          title={tr('Akun ini belum punya akses ke site mana pun.')}
          description={tr('Minta admin memberi akses.')}
        />
      ) : found.length === 0 ? (
        <EmptyState
          className="min-h-96"
          icon={MapPinned}
          title={tr('Tidak ada site yang cocok')}
          description={tr('Coba kata lain atau hapus pencarian.')}
        />
      ) : (
        <ul className={GRID}>
          {found.map((site) => (
            <SiteCard key={site.id} site={site} />
          ))}
        </ul>
      )}
    </PageBody>
  )
}

function SiteCard({ site }: { site: SiteSummary }) {
  const online = site.state === 'live'
  const [leaving, setLeaving] = useLeaving()
  const titleId = `site-${site.id}`
  return (
    <li
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-control border border-line bg-surface-1 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="min-w-0 text-section font-semibold text-ink">
          {site.name}
        </h2>
        <Badge tone={online ? 'operating' : 'breakdown'}>{online ? 'Online' : 'Offline'}</Badge>
      </div>
      <SitePreview id={site.id} name={site.name} />
      <SiteFigures site={site} />
      {site.href ? (
        <Button asChild className="mt-auto w-full">
          {/* muat ulang penuh: data site mulai dari kosong */}
          <a
            href={site.href}
            onClick={(e) => {
              // tab atau jendela baru: halaman ini tidak ditinggal
              if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) setLeaving(site.name)
            }}
          >
            {tr('Buka site')} <span className="sr-only">{site.name}</span>
          </a>
        </Button>
      ) : (
        <p className="mt-auto text-ui text-ink-2">
          {tr('Role kamu di site ini belum punya menu. Minta admin menambah akses.')}
        </p>
      )}
      {leaving ? <SiteLoading title={tr('Membuka {0}', leaving)} /> : null}
    </li>
  )
}

function SiteFigures({ site: { state, ageS, units, production, openAlerts } }: { site: SiteSummary }) {
  if (!units)
    return (
      <p className="text-ui text-ink-2">
        {state === 'stale'
          ? dataAge(ageS ?? 0)
          : state === 'empty'
            ? ageS === null
              ? tr('Angka muncul begitu alat di site ini mengirim data.')
              : tr('Angka shift belum tersedia.')
            : tr('Data site ini tidak bisa dibaca. Dicoba lagi otomatis.')}
      </p>
    )
  const total = Object.values(units).reduce((a, b) => a + b, 0)
  return (
    <div className="tabular flex flex-col gap-4 text-ui text-ink">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-2">
        {(
          [
            ['operating', units.operating],
            ['delay', units.delay],
            ['standby', units.standby],
            // Maintenance ikut Breakdown, sama dengan strip KPI
            ['breakdown', units.breakdown + units.maintenance],
          ] as const
        ).map(([status, n]) => (
          <div key={status} className="flex flex-col gap-1">
            <dt>
              <StatusDot status={status} />
            </dt>
            <dd className="stretch-condensed text-kpi font-semibold">{fmtNumber(n)}</dd>
          </div>
        ))}
      </dl>
      <dl className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-2">{tr('Unit running (Operasi + Delay)')}</dt>
          <dd className="font-semibold">{fmtNumber(runningUnits(units))}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-2">{tr('Total unit')}</dt>
          <dd>
            <span className="font-semibold">{fmtNumber(total)}</span>
            {/* tanpa ini empat angka di atas tidak berjumlah sama dengan totalnya */}
            {units.offline > 0 ? (
              <span className="text-ink-2"> {tr('({0} offline)', fmtNumber(units.offline))}</span>
            ) : null}
          </dd>
        </div>
        {production.map((p) => (
          <div key={p.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-2">{tr('Produksi {0} / target', p.label)}</dt>
            <dd className="whitespace-nowrap">
              <span className="font-semibold">{fmtNumber(p.actual)}</span>{' '}
              <span className="text-ink-2">
                / {fmtNumber(p.target)} {p.unit}
              </span>
            </dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-2">{tr('Alert terbuka')}</dt>
          <dd className="font-semibold">{fmtNumber(openAlerts)}</dd>
        </div>
      </dl>
    </div>
  )
}

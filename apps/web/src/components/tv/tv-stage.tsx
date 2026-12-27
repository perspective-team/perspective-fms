'use client'

import { fmtNumber } from '@fms/domain'
import type { KpiShift, TvSite, UnitStatus } from '@fms/shared'
import { SEV } from '@/components/alerts/severity'
import { PerspectiveMark } from '@/components/brand/logo'
import { SiteMap, useSitePreview } from '@/components/sites/site-preview'
import { dataAge } from '@/lib/data-age'
import { tr } from '@/lib/i18n'
import { STATUS_DOT, STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { isFresh, sharedClock, topAlerts } from './wall'

/** Jarak antar bacaan; titik unit bergeser halus selama itu. */
export const POLL_MS = 5_000
/** Lebih dari sekian poin di bawah garis rencana = kuning. */
const BEHIND_POINTS = 3

const UNIT_COLOR: Record<UnitStatus, string> = {
  operating: 'text-st-operating',
  delay: 'text-st-delay',
  standby: 'text-st-standby',
  breakdown: 'text-st-breakdown',
  maintenance: 'text-st-breakdown',
  offline: 'text-st-offline',
}
const isDown = (st: UnitStatus) => st === 'breakdown' || st === 'maintenance'

/** Maintenance ikut Breakdown, sama dengan strip KPI. */
function figures(units: KpiShift['units']) {
  return [
    ['operating', units.operating],
    ['delay', units.delay],
    ['standby', units.standby],
    ['breakdown', units.breakdown + units.maintenance],
  ] as const
}

function age(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return tr('baru saja')
  if (minutes < 60) return tr('{0} mnt', minutes)
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? tr('{0} j {1} mnt', hours, minutes % 60) : tr('{0} hari', Math.floor(hours / 24))
}

export function TvStage({ sites, on, auto }: { sites: TvSite[]; on: string[]; auto: boolean }) {
  const shown = on.flatMap((id) => sites.find((s) => s.id === id) ?? [])
  const clock = sharedClock(sites)
  return (
    <section
      aria-label={tr('Sites overview')}
      className="tabular grid size-full grid-rows-[auto_minmax(0,1fr)_auto] gap-5 px-8 py-6 text-[28px] leading-tight"
    >
      <Header sites={sites} on={on} auto={auto} clock={clock} />
      <ul
        className="grid min-h-0 gap-5"
        style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
      >
        {shown.map((s) => (
          <Card key={s.id} site={s} cards={shown.length} ownClock={!clock} />
        ))}
      </ul>
      <Alerts sites={sites} />
    </section>
  )
}

function Header({
  sites,
  on,
  auto,
  clock,
}: {
  sites: TvSite[]
  on: string[]
  auto: boolean
  clock: TvSite['live']
}) {
  const units = sites.flatMap((s) => (s.units ? [s.units] : []))
  const sum = (pick: (u: KpiShift['units']) => number) => units.reduce((a, u) => a + pick(u), 0)
  const down = sum((u) => u.breakdown + u.maintenance)
  return (
    <header className="flex items-center gap-12 whitespace-nowrap">
      <PerspectiveMark className="h-14" />
      <strong className="text-[40px] font-semibold">
        {units.length < sites.length
          ? tr('{0} dari {1} site', units.length, sites.length)
          : sites.length > 1
            ? tr('Semua site')
            : sites[0]?.name}
      </strong>
      <dl className="flex gap-12 text-ink-2">
        {(
          [
            [tr('Unit'), sum((u) => Object.values(u).reduce((a, b) => a + b, 0)), false],
            [STATUS_LABEL.operating, sum((u) => u.operating), false],
            [STATUS_LABEL.breakdown, down, down > 0],
          ] as const
        ).map(([label, n, bad]) => (
          <div key={label} className="flex items-baseline gap-3">
            <dt className="flex items-center gap-3">
              {bad ? <span aria-hidden className="size-4 bg-st-breakdown" /> : null}
              {label}
            </dt>
            <dd className="text-[44px] font-semibold text-ink">{fmtNumber(n)}</dd>
          </div>
        ))}
      </dl>
      {auto ? (
        <div aria-hidden className="flex gap-2.5">
          {sites.map((s) => (
            <span
              key={s.id}
              className={cn('size-3.5 rounded-full', on.includes(s.id) ? 'bg-accent' : 'bg-surface-3')}
            />
          ))}
        </div>
      ) : null}
      {clock ? (
        <p className="ml-auto flex items-baseline gap-5 text-ink-2">
          {clock.shiftName}
          <b className="text-[56px] leading-none font-semibold text-ink">{clock.clock}</b>
          {clock.tz}
        </p>
      ) : null}
    </header>
  )
}

function Card({ site, cards, ownClock }: { site: TvSite; cards: number; ownClock: boolean }) {
  const { live } = site
  const online = site.state === 'live'
  const single = cards === 1
  const titleId = `tv-${site.id}`
  return (
    <li
      aria-labelledby={titleId}
      className={cn(
        'grid min-h-0 gap-4.5 rounded-float border border-line bg-surface-1 p-5.5',
        single
          ? 'grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-x-8'
          : 'grid-rows-[auto_minmax(0,1fr)_auto_auto]',
      )}
    >
      {/* cuma satu kartu yang cukup lebar untuk nama, jam, dan status di satu baris */}
      <div
        className={cn(
          'flex min-w-0 justify-between gap-x-4 gap-y-1',
          single ? 'items-center' : 'flex-col',
          single && 'col-span-2',
        )}
      >
        <h2
          id={titleId}
          className={cn('truncate leading-[1.2] font-semibold', single ? 'text-[46px]' : 'text-[38px]')}
        >
          {site.name}
        </h2>
        <p
          className={cn(
            'flex shrink-0 items-center gap-6 whitespace-nowrap',
            !single && 'flex-row-reverse justify-between',
          )}
        >
          {ownClock && live ? (
            <span className="text-[26px] text-ink-2">
              {live.shiftName} <b className="font-semibold text-ink">{live.clock}</b> {live.tz}
            </span>
          ) : null}
          <span className="flex items-center gap-2.5 font-semibold">
            <span
              aria-hidden
              className={cn('size-4.5', online ? 'rounded-full bg-st-operating' : 'bg-st-breakdown')}
            />
            {online ? 'Online' : 'Offline'}
          </span>
        </p>
      </div>
      {online && site.units ? (
        <>
          <LiveMap site={site} className={single ? 'row-span-3' : undefined} />
          <Production site={site} cards={cards} />
          {single ? <Hourly hourly={live?.hourly ?? null} /> : null}
          <dl className="flex justify-between gap-3 border-t border-line pt-3.5">
            {figures(site.units).map(([status, n]) => (
              <div key={status}>
                <dt className="stretch-dense flex items-center gap-2 text-[26px] text-ink-2">
                  <span
                    aria-hidden
                    className={cn(
                      'size-3.5',
                      status === 'breakdown' ? '' : 'rounded-full',
                      STATUS_DOT[status],
                    )}
                  />
                  {STATUS_LABEL[status]}
                </dt>
                <dd
                  className={cn(
                    'stretch-condensed leading-[1.05] font-semibold',
                    single ? 'text-[76px]' : 'text-[60px]',
                  )}
                >
                  {fmtNumber(n)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <div
          className={cn(
            'row-span-3 grid place-content-center gap-3 rounded-control bg-surface-2 px-6 text-center',
            single && 'col-span-2',
          )}
        >
          <b className="text-[46px] font-semibold">
            {site.state === 'empty' ? tr('Belum ada data') : tr('Data terputus')}
          </b>
          <span className="text-ink-2">
            {site.state === 'empty'
              ? tr('Angka muncul begitu alat di site ini mengirim data.')
              : site.ageS === null
                ? tr('Dicoba lagi otomatis.')
                : `${dataAge(site.ageS)}. ${tr('Dicoba lagi otomatis.')}`}
          </span>
        </div>
      )}
    </li>
  )
}

function LiveMap({ site, className }: { site: TvSite; className?: string }) {
  const { data, isPending } = useSitePreview(site.id)
  const box = cn('relative min-h-0 overflow-hidden rounded-control bg-surface-2', className)
  if (!data?.viewBox)
    return (
      <div className={cn(box, 'grid place-content-center px-6 text-center text-ink-2')}>
        {isPending ? null : data ? tr('Site ini belum punya peta.') : tr('Peta belum bisa dimuat.')}
      </div>
    )
  const [west, north, kx, ky] = data.project
  // breakdown digambar terakhir: tidak tertutup unit lain
  const units = [...(site.live?.units ?? [])].sort((a, b) => Number(isDown(a[3])) - Number(isDown(b[3])))
  return (
    <div className={box}>
      <SiteMap id={site.id} name={site.name} map={data} line={2} />
      <svg
        viewBox={data.viewBox.join(' ')}
        aria-hidden
        className="absolute inset-0 size-full"
        fill="none"
        data-units={units.length}
      >
        {units.map(([id, lon, lat, status]) => (
          <g
            key={id}
            className={UNIT_COLOR[status]}
            strokeLinecap={isDown(status) ? 'square' : 'round'}
            style={{
              transform: `translate(${(lon - west) * kx}px, ${(north - lat) * ky}px)`,
              // 10 gambar per detik cukup halus dan ringan untuk PC di belakang TV
              transition: `transform ${POLL_MS}ms steps(50)`,
            }}
          >
            <path
              d="M0 0h0"
              className="stroke-road-casing"
              strokeWidth={19}
              vectorEffect="non-scaling-stroke"
            />
            <path d="M0 0h0" stroke="currentColor" strokeWidth={13} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
    </div>
  )
}

function Production({ site, cards }: { site: TvSite; cards: number }) {
  const progress = site.live?.progress ?? null
  const rows = site.production.map((p) => {
    const done = p.target > 0 ? p.actual / p.target : null
    const behind = done === null || progress === null ? 0 : (progress - done) * 100
    return { ...p, done, behind, low: behind > BEHIND_POINTS }
  })
  const late = rows.filter((p) => p.low)
  // beberapa material tertinggal: satu baris keterangan, supaya peta atau grafik per jam tidak terjepit
  const joined = cards !== 2 && late.length > 1
  return (
    <ul
      className={cn('grid gap-4', cards === 2 && 'gap-7')}
      style={
        cards === 2
          ? { gridTemplateColumns: `repeat(${Math.max(1, site.production.length)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {rows.map(({ done, behind, low, ...p }) => (
        <li key={p.label} className="min-w-0">
          <p
            className={cn(
              'flex flex-wrap items-baseline justify-between gap-x-3 whitespace-nowrap text-ink-2',
              cards === 2 && 'stretch-dense text-[26px]',
            )}
          >
            <span>
              {p.label} {done === null ? null : `${fmtNumber(Math.floor(done * 100))}%`}
            </span>
            <span>
              <b
                className={cn(
                  'font-semibold text-ink',
                  cards === 1 && rows.length < 3 ? 'text-[48px]' : 'text-[36px]',
                )}
              >
                {fmtNumber(p.actual)}
              </b>{' '}
              / {fmtNumber(p.target)} {p.unit}
            </span>
          </p>
          {done === null ? null : (
            <div aria-hidden className="relative mt-1.5 h-5 rounded-control bg-surface-3">
              <span
                className={cn(
                  'absolute inset-y-0 left-0 rounded-control',
                  low ? 'bg-st-delay' : 'bg-st-operating',
                )}
                style={{ width: `${Math.min(100, done * 100)}%` }}
              />
              {progress === null ? null : (
                <span
                  className="absolute -inset-y-1.5 -ml-0.5 w-1.5 bg-ink outline-3 outline-surface-1"
                  style={{ left: `${progress * 100}%` }}
                />
              )}
            </div>
          )}
          {low && !joined ? (
            <p className="mt-2 text-[26px]">
              {tr('{0} poin di bawah rencana jam ini', fmtNumber(Math.round(behind)))}
            </p>
          ) : null}
        </li>
      ))}
      {joined ? (
        <li className="-mt-1 text-[26px]">
          {tr(
            'Di bawah rencana: {0} poin',
            late.map((p) => `${p.label} ${fmtNumber(Math.round(p.behind))}`).join(', '),
          )}
        </li>
      ) : null}
    </ul>
  )
}

function Hourly({ hourly }: { hourly: NonNullable<TvSite['live']>['hourly'] }) {
  if (!hourly) return <div />
  const top = Math.max(hourly.plan, ...hourly.hours.map((h) => h.volume ?? 0)) || 1
  return (
    <figure className="flex min-h-0 flex-col gap-2.5">
      <figcaption className="text-[26px] text-ink-2">
        {tr('{0} per jam ({1})', hourly.label, hourly.unit)}
      </figcaption>
      <ol className="flex min-h-0 flex-1 gap-2.5">
        {hourly.hours.map(({ hour, volume }) => (
          <li
            key={hour}
            className="flex min-w-0 flex-1 flex-col items-center text-[24px] text-ink-2"
            aria-label={`${hour}: ${volume === null ? tr('Belum ada data') : fmtNumber(volume)}`}
          >
            <span className="flex min-h-0 w-full flex-1 items-end">
              <span
                className={cn(
                  'min-h-1 w-full rounded-t-control',
                  volume === null
                    ? 'bg-surface-3'
                    : volume < hourly.plan * (1 - BEHIND_POINTS / 100)
                      ? 'bg-st-delay'
                      : 'bg-st-operating',
                )}
                style={{ height: `${((volume ?? 0) / top) * 100}%` }}
              />
            </span>
            {hour}
          </li>
        ))}
      </ol>
    </figure>
  )
}

function Alerts({ sites }: { sites: TvSite[] }) {
  const rows = topAlerts(sites)
  // site terputus sudah punya barisnya sendiri
  const unread = sites.filter((s) => s.alerts === null && s.state === 'live')
  return (
    <ul
      aria-label={tr('Alert terbuka')}
      className="rounded-float border border-line bg-surface-1 px-5.5 py-3"
    >
      {rows.map((r) => (
        <li
          key={r.key}
          className={cn(
            'grid grid-cols-[210px_410px_minmax(0,1fr)_auto_150px] items-center gap-5 border-line px-2 py-1.5 whitespace-nowrap not-first:border-t',
            isFresh(r) && 'rounded-control bg-st-breakdown/30',
          )}
        >
          <span className="flex items-center gap-3 font-semibold">
            <span
              aria-hidden
              className={cn(
                'size-4.5',
                SEV[r.severity].dot,
                r.severity === 'warning' && '[clip-path:polygon(50%_0,100%_100%,0_100%)]',
              )}
            />
            {SEV[r.severity].label}
          </span>
          <span className="truncate">{r.site}</span>
          <b className="truncate font-semibold">{r.title}</b>
          <span className="max-w-[540px] truncate text-ink-2">{r.location}</span>
          <span className="text-right text-ink-2">{r.ageS === null ? null : age(r.ageS)}</span>
        </li>
      ))}
      {unread.map((s) => (
        <li key={s.id} className="px-2 py-1.5 text-ink-2">
          {tr('Alert {0} belum bisa dibaca.', s.name)}
        </li>
      ))}
      {rows.length + unread.length === 0 ? (
        <li className="px-2 py-1.5 text-ink-2">{tr('Tidak ada alert terbuka.')}</li>
      ) : null}
    </ul>
  )
}

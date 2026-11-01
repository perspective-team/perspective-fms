'use client'

import { fmtNumber, fmtPct } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { useLive } from '@/lib/live/store'
import { cn } from '@/lib/utils'

function Tile({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 flex-col justify-center gap-0.5 px-4', className)}>
      <span className="truncate text-label text-ink-2">{label}</span>
      <div className="tabular flex items-baseline gap-1 whitespace-nowrap text-ink">{children}</div>
    </div>
  )
}

function Progress({ value }: { value: number }) {
  return (
    <div aria-hidden className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-3">
      <div className="h-full bg-chart-1" style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  )
}

/** Strip KPI shift di bawah peta. Angka berubah langsung, tanpa animasi menghitung. */
export function KpiStrip() {
  const kpi = useLive((s) => s.kpi)
  if (!kpi) {
    return (
      <div className="flex h-16 items-center rounded-float border border-line bg-surface-1/95 px-4 text-ui text-ink-2 shadow-float">
        {tr('Menunggu KPI shift dari server. Angka muncul dalam beberapa detik.')}
      </div>
    )
  }
  const ob = kpi.production.OB
  const coal = kpi.production.COAL
  const u = kpi.units
  return (
    <div className="flex h-16 items-stretch divide-x divide-line overflow-hidden rounded-float border border-line bg-surface-1/95 py-2 shadow-float backdrop-blur">
      {ob ? (
        <Tile label={tr('{0} / target', ob.label)} className="min-w-[190px] flex-1">
          <span className="stretch-condensed text-section font-semibold">{fmtNumber(ob.actual)}</span>
          <span className="text-label text-ink-2">
            / {fmtNumber(ob.target)} {ob.unit}
          </span>
          <span className="sr-only">{fmtPct(ob.target ? ob.actual / ob.target : null)}</span>
          <Progress value={ob.target ? ob.actual / ob.target : 0} />
        </Tile>
      ) : null}
      {coal ? (
        <Tile label={tr('{0} / target', coal.label)} className="min-w-[170px] flex-1">
          <span className="stretch-condensed text-section font-semibold">{fmtNumber(coal.actual)}</span>
          <span className="text-label text-ink-2">
            / {fmtNumber(coal.target)} {coal.unit}
          </span>
          <Progress value={coal.target ? coal.actual / coal.target : 0} />
        </Tile>
      ) : null}
      <Tile label={tr('Ritase shift')}>
        <span className="stretch-condensed text-section font-semibold">{fmtNumber(kpi.ritase)}</span>
        <span className="text-label text-ink-2">{tr('rit')}</span>
      </Tile>
      <Tile label={tr('Unit operasi / delay / standby / breakdown')}>
        {(
          [
            ['bg-st-operating', u.operating, 'operasi'],
            ['bg-st-delay', u.delay, 'delay'],
            ['bg-st-standby', u.standby, 'standby'],
            ['bg-st-breakdown', u.breakdown + u.maintenance, 'breakdown'],
          ] as const
        ).map(([dot, n, label]) => (
          <span
            key={label}
            className="mr-2 inline-flex items-center gap-1 text-section font-semibold"
            title={label}
          >
            <span aria-hidden className={cn('size-2 rounded-full', dot)} />
            {n}
            <span className="sr-only">{label}</span>
          </span>
        ))}
      </Tile>
      <Tile label="PA / UA">
        <span className="text-section font-semibold">{fmtPct(kpi.pa)}</span>
        <span className="text-label text-ink-2">/</span>
        <span className="text-section font-semibold">{fmtPct(kpi.ua)}</span>
      </Tile>
      <Tile label="Fuel ratio OB">
        <span className="text-section font-semibold">{fmtNumber(kpi.fuelRatio.OB ?? null, 2)}</span>
        <span className="text-label text-ink-2">L/BCM</span>
      </Tile>
      <Tile label={tr('Overspeed hari ini')}>
        <span className={cn('text-section font-semibold', kpi.overspeedToday > 0 && 'text-sev-serious')}>
          {fmtNumber(kpi.overspeedToday)}
        </span>
      </Tile>
    </div>
  )
}

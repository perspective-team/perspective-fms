'use client'

import { fmtNumber, fmtPct, pickKpiMaterials, primaryWaste } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { useLive } from '@/lib/live/store'
import { MATERIAL_BG } from '@/lib/materials'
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

function Progress({ value, color }: { value: number; color: string }) {
  return (
    <div aria-hidden className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-3">
      <div className={cn('h-full', color)} style={{ width: `${Math.min(100, value * 100)}%` }} />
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
  const entries = Object.entries(kpi.production).map(([code, p]) => ({ ...p, code }))
  const mats = pickKpiMaterials(entries)
  const waste = primaryWaste(entries)
  // 2 material: lebar sama dengan tampilan lama; 3 material: lebih rapat supaya tidak overflow di 1280 px
  const widths = mats.length > 2 ? ['min-w-[150px]'] : ['min-w-[190px]', 'min-w-[170px]']
  const u = kpi.units
  return (
    <div
      data-testid="kpi-strip"
      className="flex h-16 items-stretch divide-x divide-line overflow-hidden rounded-float border border-line bg-surface-1/95 py-2 shadow-float"
    >
      {mats.map((p, i) => (
        <Tile
          key={p.code}
          label={tr('Produksi {0} / target', p.label)}
          className={cn(widths[Math.min(i, widths.length - 1)], 'flex-1')}
        >
          <span className="stretch-condensed text-section font-semibold">{fmtNumber(p.actual)}</span>
          <span className="text-label text-ink-2">
            / {fmtNumber(p.target)} {p.unit}
          </span>
          <span className="sr-only">{fmtPct(p.target ? p.actual / p.target : null)}</span>
          <Progress value={p.target ? p.actual / p.target : 0} color={MATERIAL_BG[p.color]} />
        </Tile>
      ))}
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
      {waste ? (
        <Tile label={tr('Fuel ratio {0}', waste.label)}>
          <span className="text-section font-semibold">
            {fmtNumber(kpi.fuelRatio[waste.code] ?? null, 2)}
          </span>
          <span className="text-label text-ink-2">L/{waste.unit}</span>
        </Tile>
      ) : null}
      <Tile label={tr('Overspeed hari ini')}>
        <span className={cn('text-section font-semibold', kpi.overspeedToday > 0 && 'text-sev-serious')}>
          {fmtNumber(kpi.overspeedToday)}
        </span>
      </Tile>
    </div>
  )
}

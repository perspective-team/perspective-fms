'use client'

import { fmtDateShort, fmtNumber, fmtPct, fmtQty, fmtTime } from '@fms/domain'
import type { HaulGroup } from '@fms/shared'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { Badge } from '@/components/live/status-badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { HAUL_LABEL, totalHauledNote } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

export type HaulView = HaulGroup | 'all'
/** `now` = plan sampai saat ini, `full` = sampai hari produksi berjalan selesai. null = plan belum diisi. */
type Plan = { now: number | null; full: number | null }
type Metric = { actual: number; plan: Plan }
export type HaulGroupReport = {
  group: HaulGroup
  ritase: number
  production: Metric
  fuel: Metric
  ewh: Metric
  tonKm: number
  fuelRatio: { actual: number | null; plan: number | null }
  units: { running: number; breakdown: number; standby: number }
}
export type HaulReport = {
  view: HaulView
  daily: boolean
  groups: HaulGroupReport[]
  points: { t: string; plan: number | null; actual: number | null }[]
}

export const TON_KM = 'L/ton km'

/** `total` = halaman ini menampilkan jumlah ton kedua kelompok, jadi tab Semua diberi keterangan. */
export function HaulTabs({
  value,
  onChange,
  total,
}: {
  value: HaulView
  onChange: (v: HaulView) => void
  total?: boolean
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as HaulView)}>
      <TabsList aria-label={tr('Kelompok hauling')}>
        <TabsTrigger value="internal">{HAUL_LABEL.internal}</TabsTrigger>
        <TabsTrigger value="external">{HAUL_LABEL.external}</TabsTrigger>
        <TabsTrigger value="all">{tr('Semua')}</TabsTrigger>
      </TabsList>
      {total && value === 'all' ? <p className="text-dense text-ink-2">{totalHauledNote()}</p> : null}
    </Tabs>
  )
}

/**
 * Tab kelompok hauling satu halaman. `available` = jawaban server (undefined selama memuat): tab cuma tampil di site
 * yang membagi internal/eksternal dan tidak hilang saat data tab lain sedang dimuat.
 */
export function useHaulAvailable(available: boolean | undefined): boolean {
  const [has, setHas] = useState(false)
  useEffect(() => {
    if (available !== undefined) setHas(available)
  }, [available])
  return has
}

/** Rata-rata jumlah truk per status selama periode. */
export function HaulPills({ groups }: { groups: HaulGroupReport[] }) {
  const hint = tr('Rata-rata jumlah truk di status ini selama periode (jam unit dibagi panjang periode).')
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => (
        <div key={g.group} className="flex flex-wrap items-center gap-2">
          <span className="min-w-36 text-dense text-ink-2">
            {tr('Rata-rata unit {0}', HAUL_LABEL[g.group])}
          </span>
          {(
            [
              ['operating', 'Running', g.units.running],
              ['breakdown', 'Breakdown', g.units.breakdown],
              ['standby', 'Standby', g.units.standby],
            ] as const
          ).map(([tone, label, n]) => (
            <Badge key={label} tone={tone} title={hint} className="px-3 py-1 text-dense">
              {label} <span className="tabular font-semibold">{fmtNumber(n, 1)}</span>
            </Badge>
          ))}
        </div>
      ))}
    </div>
  )
}

export const ratioOf = (actual: number | null, plan: number | null) =>
  actual !== null && plan !== null && plan > 0 ? actual / plan : null

type PairRow = { group: HaulGroup; plan: number | null; actual: number | null }

/** Batang plan dan aktual bersebelahan per kelompok, dengan persen capaian di atasnya. */
function PlanVsActual({
  title,
  unit,
  decimals,
  rows,
  note,
}: {
  title: string
  unit: string
  decimals: number
  rows: PairRow[]
  note?: string
}) {
  const build = useCallback(
    (c: ThemeColors) => {
      const label = {
        show: true,
        position: 'top',
        color: c.ink,
        fontSize: 12,
        formatter: (p: { value: number | null }) => (p.value == null ? '' : fmtNumber(p.value, decimals)),
      }
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => fmtQty(v, unit, decimals) },
        legend: { data: ['Plan', tr('Aktual')] },
        grid: { left: 8, right: 8, top: 48, bottom: 8, containLabel: true },
        xAxis: { type: 'category', data: rows.map((r) => HAUL_LABEL[r.group]) },
        yAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmtNumber(v, decimals) } },
        series: [
          {
            name: 'Plan',
            type: 'bar',
            data: rows.map((r) => r.plan),
            barMaxWidth: 72,
            itemStyle: { color: c['chart-2'] },
            label,
          },
          {
            name: tr('Aktual'),
            type: 'bar',
            data: rows.map((r) => r.actual),
            barMaxWidth: 72,
            itemStyle: { color: c['chart-1'] },
            label,
          },
        ],
      }
    },
    [rows, unit, decimals],
  )
  return (
    <section className="flex flex-col gap-2 rounded-control border border-line bg-surface-1 p-4">
      <Chart
        title={title}
        build={build}
        height={240}
        table={{
          columns: [tr('Kelompok'), `Plan (${unit})`, `${tr('Aktual')} (${unit})`, tr('Capaian')],
          rows: rows.map((r) => [
            HAUL_LABEL[r.group],
            fmtNumber(r.plan, decimals),
            fmtNumber(r.actual, decimals),
            fmtPct(ratioOf(r.actual, r.plan), 1),
          ]),
        }}
      />
      <div className="tabular flex flex-wrap gap-x-4 gap-y-1 text-dense text-ink-2">
        {rows.map((r) => (
          <span key={r.group}>
            {rows.length > 1 ? `${HAUL_LABEL[r.group]} ` : ''}
            <span className="font-semibold text-ink">{fmtPct(ratioOf(r.actual, r.plan), 1)}</span>{' '}
            {tr('dari plan')}
          </span>
        ))}
      </div>
      {note ? <p className="text-label text-ink-3">{note}</p> : null}
    </section>
  )
}

/** `production` mati di halaman Fuel (cuma fuel consumption dan fuel ratio). */
export function PlanVsActualCharts({
  groups,
  production = true,
}: {
  groups: HaulGroupReport[]
  production?: boolean
}) {
  const rows = useMemo(
    () => ({
      production: groups.map((g) => ({
        group: g.group,
        plan: g.production.plan.now,
        actual: g.production.actual,
      })),
      fuel: groups.map((g) => ({ group: g.group, plan: g.fuel.plan.now, actual: g.fuel.actual })),
      ratio: groups.map((g) => ({ group: g.group, plan: g.fuelRatio.plan, actual: g.fuelRatio.actual })),
    }),
    [groups],
  )
  // hari masih berjalan: batang plan cuma sampai sekarang, plan penuhnya ditulis di bawah
  const note = (k: 'production' | 'fuel', unit: string) => {
    const running = groups.filter((g) => g[k].plan.full !== null && g[k].plan.now !== g[k].plan.full)
    if (running.length === 0) return undefined
    return tr(
      'Plan dihitung sampai saat ini. Plan penuh: {0}.',
      running
        .map((g) => `${groups.length > 1 ? `${HAUL_LABEL[g.group]} ` : ''}${fmtQty(g[k].plan.full, unit)}`)
        .join(', '),
    )
  }
  return (
    <div className={cn('grid grid-cols-1 gap-4', production ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
      {production ? (
        <PlanVsActual
          title={tr('Produksi, plan vs aktual')}
          unit="ton"
          decimals={0}
          rows={rows.production}
          note={note('production', 'ton')}
        />
      ) : null}
      <PlanVsActual
        title={tr('Fuel consumption, plan vs aktual')}
        unit="L"
        decimals={0}
        rows={rows.fuel}
        note={note('fuel', 'L')}
      />
      <PlanVsActual
        title={tr('Fuel ratio, plan vs aktual')}
        unit={TON_KM}
        decimals={3}
        rows={rows.ratio}
        note={tr('Liter truk hauling dibagi ton x jarak angkut. Makin kecil makin hemat.')}
      />
    </div>
  )
}

/** Jumlah berjalan; berhenti (null) di titik pertama yang belum ada nilainya. */
function cumulative(xs: (number | null)[]): (number | null)[] {
  let total: number | null = 0
  return xs.map((x) => {
    total = total === null || x === null ? null : total + x
    return total
  })
}

/** Pencapaian per jam (atau per hari): batang aktual di dalam kotak plan, garis plan dan aktual kumulatif, tabel angka. */
export function PlanTimeline({ report }: { report: HaulReport }) {
  const { points, daily, view } = report
  const s = useMemo(() => {
    const plan = points.map((p) => p.plan)
    const actual = points.map((p) => p.actual)
    return {
      labels: points.map((p) => (daily ? fmtDateShort(p.t) : fmtTime(p.t))),
      plan,
      actual,
      planCum: cumulative(plan),
      actualCum: cumulative(actual),
    }
  }, [points, daily])

  const build = useCallback(
    (c: ThemeColors) => ({
      tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => fmtQty(v, 'ton') },
      legend: { data: [tr('Aktual'), 'Plan', tr('Plan kumulatif'), tr('Aktual kumulatif')] },
      grid: { left: 8, right: 8, top: 48, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: s.labels },
      yAxis: [
        { type: 'value', name: 'ton' },
        { type: 'value', name: tr('kumulatif'), splitLine: { show: false } },
      ],
      series: [
        {
          name: tr('Aktual'),
          type: 'bar',
          data: s.actual,
          barGap: '-100%',
          barMaxWidth: 36,
          itemStyle: { color: c['st-operating'], borderRadius: 0 },
        },
        {
          name: 'Plan',
          type: 'bar',
          data: s.plan,
          barMaxWidth: 36,
          itemStyle: {
            color: 'transparent',
            borderColor: c['chart-2'],
            borderWidth: 1.5,
            borderType: 'dashed',
            borderRadius: 0,
          },
        },
        {
          name: tr('Plan kumulatif'),
          type: 'line',
          yAxisIndex: 1,
          data: s.planCum,
          itemStyle: { color: c['chart-2'] },
        },
        {
          name: tr('Aktual kumulatif'),
          type: 'line',
          yAxisIndex: 1,
          data: s.actualCum,
          itemStyle: { color: c['chart-1'] },
        },
      ],
    }),
    [s],
  )

  const rows: { label: string; values: (number | null)[] }[] = [
    { label: tr('Aktual'), values: s.actual },
    { label: 'Plan', values: s.plan },
    { label: tr('Plan kumulatif'), values: s.planCum },
    { label: tr('Aktual kumulatif'), values: s.actualCum },
  ]
  return (
    <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
      <Chart
        title={
          view === 'all'
            ? daily
              ? tr('Total diangkut per hari, plan vs aktual')
              : tr('Total diangkut per jam, plan vs aktual')
            : daily
              ? tr('Pencapaian produksi per hari')
              : tr('Pencapaian produksi per jam')
        }
        build={build}
        height={300}
      />
      <div className="overflow-x-auto rounded-control border border-line">
        <table className="tabular w-full text-label">
          <thead className="text-ink-2">
            <tr className="border-b border-line">
              <th className="sticky left-0 bg-surface-1 px-2 py-1 text-left font-medium">ton</th>
              {s.labels.map((l, i) => (
                <th key={points[i]?.t} className="px-1.5 py-1 text-right font-medium whitespace-nowrap">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {rows.map((r, ri) => (
              <tr key={r.label}>
                <th className="sticky left-0 bg-surface-1 px-2 py-1 text-left font-medium whitespace-nowrap text-ink">
                  {r.label}
                </th>
                {r.values.map((v, i) => (
                  <td
                    key={points[i]?.t}
                    className={cn('px-1.5 py-1 text-right', ri === 0 ? 'text-ink' : 'text-ink-2')}
                  >
                    {fmtNumber(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!daily ? (
        <p className="text-label text-ink-3">
          {tr('Plan bulan dibagi rata ke hari dan jam kerja. Jam istirahat plannya nol.')}
        </p>
      ) : null}
    </section>
  )
}

/** Plan bulan di periode ini belum diimport. */
export function MissingPlan({ groups }: { groups: HaulGroupReport[] }) {
  const missing = groups.filter((g) => g.production.plan.full === null)
  if (missing.length === 0) return null
  return (
    <p className="rounded-control border border-line bg-surface-1 px-4 py-3 text-dense text-ink-2">
      {tr(
        'Plan {0} untuk periode ini belum diisi, jadi capaian belum bisa dihitung. Import di Pengaturan, tab Plan bulanan.',
        missing.map((g) => HAUL_LABEL[g.group]).join(', '),
      )}
    </p>
  )
}

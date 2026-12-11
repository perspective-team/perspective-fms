'use client'

import { fmtNumber, fmtPct, siteDate } from '@fms/domain'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ComponentProps, useCallback, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { cn } from '@/lib/utils'

type Stats = {
  period: { label: string }
  categories: { code: string; name: string; count: number; hours: number }[]
  summary: { count: number; mttrMin: number | null; responseMin: number | null }
  mtbfH: number | null
  perUnit: { unitId: string; cls: string; pa: number | null; ma: number | null; breakdownH: number }[]
}

function Tile({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="rounded-control border border-line bg-surface-1 p-4">
      <p className="text-dense text-ink-2">{label}</p>
      <p className="tabular">
        <span className="stretch-condensed text-kpi font-semibold text-ink">{value}</span>{' '}
        <span className="text-dense text-ink-2">{unit}</span>
      </p>
    </div>
  )
}

/** Statistik breakdown per periode (shift ini, hari ini, 30 hari, atau satu tanggal): MTTR, MTBF, respon, kategori terbanyak, PA terendah. */
export function BreakdownStats() {
  const [period, setPeriod] = useState<PeriodPreset | 'custom'>('30d')
  const [date, setDate] = useState('')
  const today = siteDate(siteNow())
  const params = new URLSearchParams({ period })
  if (period === 'custom') params.set('from', date)
  const q = useQuery({
    queryKey: ['breakdown-stats', period, date],
    queryFn: () => api<Stats>(`/api/breakdowns/stats?${params}`),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
  const d = q.data
  const filter = (
    <div className="flex flex-wrap items-center gap-2">
      <PeriodFilter
        // tanggal dipilih: tidak ada tombol preset yang aktif
        value={period === 'custom' ? ('' as PeriodPreset) : period}
        onChange={setPeriod}
        options={['shift', 'today', '30d']}
      />
      <label className="flex items-center gap-2 text-dense text-ink-2">
        {tr('Tanggal')}
        <input
          type="date"
          value={period === 'custom' ? date : ''}
          max={today}
          onChange={(e) => {
            if (!e.target.value) return
            setDate(e.target.value)
            setPeriod('custom')
          }}
          className={cn(
            'tabular h-8 rounded-control border bg-surface-2 px-2 text-dense text-ink',
            period === 'custom' ? 'border-accent-line/60' : 'border-line',
          )}
        />
      </label>
    </div>
  )
  const build = useCallback(
    () => ({
      tooltip: { trigger: 'axis' },
      grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: 'value', minInterval: 1 },
      yAxis: { type: 'category', data: [...(d?.categories ?? [])].reverse().map((c) => c.name) },
      series: [
        {
          name: tr('Kejadian'),
          type: 'bar',
          data: [...(d?.categories ?? [])].reverse().map((c) => c.count),
          barMaxWidth: 18,
          itemStyle: { borderRadius: [0, 4, 4, 0] },
        },
      ],
    }),
    [d],
  )
  const title = d ? tr('Statistik: {0}', d.period.label) : tr('Statistik breakdown')
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section font-semibold text-ink">{title}</h2>
        {filter}
      </div>
      {q.isPending ? (
        <LoadingRows rows={4} />
      ) : q.isError || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Statistik gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <StatsBody d={d} build={build} />
      )}
    </section>
  )
}

function StatsBody({ d, build }: { d: Stats; build: ComponentProps<typeof Chart>['build'] }) {
  return (
    <>
      {d.summary.count === 0 ? (
        <p className="text-dense text-ink-3">{tr('Tidak ada breakdown di periode ini.')}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Breakdown" value={fmtNumber(d.summary.count)} unit="kejadian" />
        <Tile label="MTTR" value={fmtNumber((d.summary.mttrMin ?? 0) / 60, 1)} unit={tr('jam')} />
        <Tile label="MTBF" value={fmtNumber(d.mtbfH, 0)} unit={tr('jam kerja')} />
        <Tile
          label={tr('Respon control room')}
          value={fmtNumber(d.summary.responseMin, 1)}
          unit={tr('mnt')}
        />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-control border border-line bg-surface-1 p-4">
          <Chart
            title={tr('Kategori kerusakan terbanyak')}
            build={build}
            table={{
              columns: [tr('Kategori'), tr('Kejadian'), tr('Total jam')],
              rows: d.categories.map((c) => [c.name, c.count, fmtNumber(c.hours, 1)]),
            }}
          />
        </div>
        <div className="rounded-control border border-line bg-surface-1">
          <h3 className="border-b border-line px-4 py-3 text-section font-semibold text-ink">
            {tr('PA terendah')}
          </h3>
          <table className="w-full text-dense">
            <thead className="text-label text-ink-2">
              <tr className="border-b border-line">
                <th className="px-4 py-2 text-left font-medium">Unit</th>
                <th className="px-4 py-2 text-right font-medium">PA</th>
                <th className="px-4 py-2 text-right font-medium">MA</th>
                <th className="px-4 py-2 text-right font-medium">Breakdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {d.perUnit.slice(0, 8).map((u) => (
                <tr key={u.unitId}>
                  <td className="px-4 py-1.5 font-semibold text-ink">{u.unitId}</td>
                  <td className="tabular px-4 py-1.5 text-right text-ink">{fmtPct(u.pa, 1)}</td>
                  <td className="tabular px-4 py-1.5 text-right text-ink-2">{fmtPct(u.ma, 1)}</td>
                  <td className="tabular px-4 py-1.5 text-right text-ink-2">
                    {tr('{0} jam', fmtNumber(u.breakdownH, 1))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

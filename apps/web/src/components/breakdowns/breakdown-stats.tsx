'use client'

import { fmtNumber, fmtPct } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { Chart } from '@/components/charts/chart'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'

type Stats = {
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

/** Statistik breakdown 30 hari: MTTR, MTBF, respon, kategori terbanyak, unit dengan PA terendah. */
export function BreakdownStats() {
  const q = useQuery({
    queryKey: ['breakdown-stats'],
    queryFn: () => api<Stats>('/api/breakdowns/stats?period=30d'),
    staleTime: 60_000,
  })
  const d = q.data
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
  if (q.isPending) return <LoadingRows rows={4} />
  if (q.isError || !d) return <ErrorState message={q.error?.message ?? tr('Statistik gagal dimuat')} />
  return (
    <section aria-label={tr('Statistik 30 hari')} className="flex flex-col gap-4">
      <h2 className="text-section font-semibold text-ink">{tr('Statistik 30 hari')}</h2>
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
    </section>
  )
}

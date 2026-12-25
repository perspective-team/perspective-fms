'use client'

import {
  fmtDateShort,
  fmtDateTime,
  fmtNumber,
  fmtPct,
  fmtQty,
  fmtTime,
  fuelRatioUnit,
  startOfSiteDate,
} from '@fms/domain'
import { Droplets } from 'lucide-react'
import { useCallback } from 'react'
import { Chart } from '@/components/charts/chart'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import type { PeriodValue } from '@/lib/period-range'
import { failed } from '@/lib/query-client'
import type { ThemeColors } from '@/lib/theme-colors'
import { useUnitTab } from '@/lib/units-queries'
import type { UnitFuel } from '@/server/modules/units/unit-tabs.service'
import { Panel, Stat } from './tab-parts'

const TH = 'h-10 px-4 text-label font-medium text-ink-2'
const TD = 'h-12 px-4 border-b border-line-subtle whitespace-nowrap'

/** Label sumbu X: jam (bucket per jam) atau tanggal produksi (bucket per hari). */
const bucketLabel = (d: UnitFuel, at: string) =>
  d.bucket === 'day' ? fmtDateShort(startOfSiteDate(at)) : fmtTime(at)

/** Tab Fuel: pemakaian, rasio per produksi, fuel saat idle, grafik per jam/hari, dan tabel isi fuel. */
export function TabFuel({ unitId, period }: { unitId: string; period: PeriodValue }) {
  const q = useUnitTab<UnitFuel>(unitId, 'fuel', period)
  const d = q.data

  const build = useCallback(
    (c: ThemeColors) => ({
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => fmtQty(v, 'L', 1) },
      grid: { top: 32 },
      xAxis: { type: 'category', data: d ? d.series.map((s) => bucketLabel(d, s.at)) : [] },
      yAxis: { type: 'value', name: tr('Liter') },
      series: [
        {
          type: 'bar',
          data: (d?.series ?? []).map((s) => Math.round(s.usedL * 10) / 10),
          barMaxWidth: d?.bucket === 'day' ? 28 : 18,
          itemStyle: { color: c['chart-1'] },
        },
      ],
    }),
    [d],
  )

  if (q.isPending) return <LoadingRows rows={6} />
  if (failed(q) || !d)
    return (
      <ErrorState
        message={q.error?.message ?? tr('Data fuel gagal dimuat')}
        onRetry={() => void q.refetch()}
      />
    )
  const byDay = d.bucket === 'day'

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label={tr('Total liter')} value={fmtQty(d.usedL, 'L')} />
        <Stat label={tr('L/jam')} value={fmtNumber(d.rateLph, 1)} sub={tr('Saat mesin menyala')} />
        <Stat
          label={fuelRatioUnit(d.materialUnit ?? 'BCM')}
          value={fmtNumber(d.lPerUnit, 2)}
          sub={tr('Fuel ratio (L/BCM)')}
        />
        <Stat
          label={tr('Fuel saat idle')}
          value={fmtQty(d.idleFuelL, 'L')}
          sub={d.usedL > 0 ? tr('{0} dari total', fmtPct(d.idleFuelL / d.usedL)) : undefined}
        />
      </div>

      {d.series.length === 0 ? (
        <EmptyState
          icon={Droplets}
          title={tr('Belum ada pemakaian fuel di periode ini')}
          description={tr('Grafik muncul begitu unit mulai memakai fuel.')}
        />
      ) : (
        <Panel>
          <Chart
            title={byDay ? tr('Pemakaian fuel per hari') : tr('Pemakaian fuel per jam')}
            build={build}
            table={{
              columns: [byDay ? tr('Tanggal') : tr('Jam'), tr('Liter')],
              rows: d.series.map((s) => [bucketLabel(d, s.at), fmtNumber(s.usedL, 1)]),
            }}
          />
        </Panel>
      )}

      <section className="overflow-hidden rounded-control border border-line bg-surface-1">
        <header className="border-b border-line px-4 py-3">
          <h3 className="text-section font-semibold text-ink">{tr('Isi fuel')}</h3>
        </header>
        {d.refuels.length === 0 ? (
          <p className="px-4 py-4 text-dense text-ink-2">{tr('Belum ada isi fuel di periode ini.')}</p>
        ) : (
          <div className="max-h-120 overflow-auto">
            <table className="w-full text-dense">
              <thead className="sticky top-0 bg-surface-1 text-left">
                <tr className="border-b border-line">
                  <th className={TH}>{byDay ? tr('Waktu') : tr('Jam')}</th>
                  <th className={`${TH} text-right`}>{tr('Liter')}</th>
                  <th className={`${TH} text-right`}>HM</th>
                  <th className={TH}>{tr('Sumber')}</th>
                  <th className={TH}>{tr('Fuelman')}</th>
                </tr>
              </thead>
              <tbody>
                {d.refuels.map((r) => (
                  <tr key={r.id} className="even:bg-row-alt hover:bg-surface-2">
                    <td className={`${TD} tabular text-ink`}>{byDay ? fmtDateTime(r.ts) : fmtTime(r.ts)}</td>
                    <td className={`${TD} tabular text-right text-ink`}>{fmtNumber(r.liters, 1)}</td>
                    <td className={`${TD} tabular text-right text-ink-2`}>{fmtNumber(r.hm, 1)}</td>
                    <td className={`${TD} text-ink-2`}>{r.source}</td>
                    <td className={`${TD} text-ink-2`}>{r.fuelman ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

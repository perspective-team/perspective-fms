'use client'

import {
  fmtDateShort,
  fmtDuration,
  fmtMinutes,
  fmtNumber,
  fmtPct,
  fmtQty,
  startOfSiteDate,
  unitLabel,
} from '@fms/domain'
import { useCallback } from 'react'
import { Chart } from '@/components/charts/chart'
import { StatusBadge } from '@/components/live/status-badge'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import type { PeriodValue } from '@/lib/period-range'
import { failed } from '@/lib/query-client'
import type { ThemeColors } from '@/lib/theme-colors'
import { useUnitTab } from '@/lib/units-queries'
import type { UnitPerformance } from '@/server/modules/units/unit-tabs.service'
import { Panel, Stat } from './tab-parts'

const hours = (s: number) => fmtQty(s / 3600, tr('jam'), 1)
const dayLabel = (date: string) => fmtDateShort(startOfSiteDate(date))

/** Waktu rata-rata per fase siklus (detik), urut sesuai jalannya satu ritase. Kosong untuk excavator. */
function phaseRows(d: UnitPerformance): [string, number | null][] {
  const p = d.phases
  if (!p) return []
  return [
    [tr('Antri muat'), p.queueLoadS],
    [tr('Muat'), p.loadS],
    [tr('Angkut'), p.haulS],
    [tr('Antri buang'), p.queueDumpS],
    [tr('Buang'), p.dumpS],
    [tr('Kembali'), p.returnS],
  ]
}

/** Truk: jumlah ritase per hari. Excavator: volume yang dimuat per hari. */
const dailyOf = (d: UnitPerformance, r: { ritase: number; volume: number }) =>
  d.asLoader ? Math.round(r.volume) : r.ritase

/** Tab Kinerja: ritase, produksi, ketersediaan (PA/MA/UA/EU), jam per status, waktu per fase siklus. */
export function TabPerformance({ unitId, period }: { unitId: string; period: PeriodValue }) {
  const q = useUnitTab<UnitPerformance>(unitId, 'performance', period)
  const d = q.data

  const buildPhases = useCallback(
    (c: ThemeColors) => {
      const rows = d ? phaseRows(d) : []
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => fmtMinutes(v) },
        // batang mendatar supaya nama fase tidak saling tabrak
        grid: { top: 16, left: 8, right: 24, containLabel: true },
        yAxis: { type: 'category', inverse: true, data: rows.map(([label]) => label) },
        xAxis: { type: 'value' },
        series: [
          {
            type: 'bar',
            data: rows.map(([, s]) => (s == null ? null : Math.round((s / 60) * 10) / 10)),
            barMaxWidth: 24,
            itemStyle: { color: c['chart-1'] },
          },
        ],
      }
    },
    [d],
  )

  const buildDaily = useCallback(
    (c: ThemeColors) => ({
      tooltip: {
        trigger: 'axis',
        valueFormatter: (v: number) =>
          d?.asLoader ? fmtQty(v, unitLabel(d.materialUnit ?? 'BCM')) : fmtNumber(v),
      },
      grid: { top: 16 },
      xAxis: { type: 'category', data: (d?.daily ?? []).map((r) => dayLabel(r.date)) },
      yAxis: { type: 'value' },
      series: [
        {
          type: 'bar',
          data: d ? d.daily.map((r) => dailyOf(d, r)) : [],
          barMaxWidth: 28,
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
        message={q.error?.message ?? tr('Data kinerja gagal dimuat')}
        onRetry={() => void q.refetch()}
      />
    )

  const volume = d.materialUnit ? fmtQty(d.volume, unitLabel(d.materialUnit)) : '-'
  const noWork = d.volume === 0 && (d.ritase ?? 0) === 0

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {d.asLoader ? (
          <Stat label={tr('Produksi yang dimuat alat ini')} value={volume} />
        ) : (
          <>
            <Stat label={tr('Ritase')} value={fmtNumber(d.ritase)} />
            <Stat label={tr('Produksi')} value={volume} />
            <Stat label={tr('Rit/jam')} value={fmtNumber(d.ritPerHour, 2)} />
          </>
        )}
        <Stat label={tr('Waktu siklus rata-rata')} value={fmtDuration(d.avgCycleS)} />
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="PA" value={fmtPct(d.model.PA, 1)} sub={tr('Ketersediaan fisik')} />
        <Stat label="MA" value={fmtPct(d.model.MA, 1)} sub={tr('Ketersediaan mekanis')} />
        <Stat label="UA" value={fmtPct(d.model.UA, 1)} sub={tr('Utilisasi')} />
        <Stat label="EU" value={fmtPct(d.model.EU, 1)} sub={tr('Utilisasi efektif')} />
        <Stat label="EWH" value={hours(d.model.EWH)} sub={tr('Jam kerja efektif (operasi)')} />
      </div>

      <Panel>
        <h3 className="mb-3 text-section font-semibold text-ink">{tr('Jam per status')}</h3>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 xl:grid-cols-4">
          {(
            [
              ['operating', d.hours.operating],
              ['standby', d.hours.standby],
              ['delay', d.hours.delay],
              ['breakdown', d.hours.breakdown],
            ] as const
          ).map(([st, s]) => (
            <div key={st} className="flex flex-col gap-1">
              <dt>
                <StatusBadge status={st} />
              </dt>
              <dd className="tabular text-title font-semibold text-ink">{hours(s)}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      {noWork ? (
        <EmptyState
          title={tr('Belum ada ritase di periode ini')}
          description={tr('Grafik muncul begitu unit menyelesaikan ritase.')}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {d.phases ? (
            <Panel className="xl:col-span-2">
              <Chart
                title={tr('Waktu per fase siklus (menit)')}
                build={buildPhases}
                table={{
                  columns: [tr('Fase'), tr('Menit')],
                  rows: phaseRows(d).map(([label, s]) => [label, s == null ? null : fmtNumber(s / 60, 1)]),
                }}
              />
            </Panel>
          ) : null}
          {d.daily.length > 0 ? (
            <Panel>
              <Chart
                title={d.asLoader ? tr('Produksi per hari') : tr('Ritase per hari')}
                build={buildDaily}
                table={{
                  columns: [tr('Tanggal'), d.asLoader ? tr('Volume') : tr('Ritase')],
                  rows: d.daily.map((r) => [dayLabel(r.date), fmtNumber(dailyOf(d, r))]),
                }}
              />
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  )
}

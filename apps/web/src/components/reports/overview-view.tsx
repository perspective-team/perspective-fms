'use client'

import { fmtDateShort, fmtNumber, fmtPct, fmtTime } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { api } from '@/lib/api'
import { CLASS_LABEL } from '@/lib/status'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

type TM = { PA: number | null; MA: number | null; UA: number | null; EU: number | null }
type Overview = {
  period: { label: string; from: string; to: string; preset: string }
  production: { materialCode: string; actual: number; target: number; ritase: number }[]
  stripRatio: number | null
  stripRatioPlan: number
  fuelRatio: { OB: number | null; COAL: number | null }
  fuelRatioTarget: Record<string, number>
  availabilityTarget: { PA: number; MA: number; UA: number; EU: number }
  timeModel: TM
  timeByClass: { cls: string; seconds: Record<string, number>; model: TM }[]
  hourly: { hour: string; materialCode: string; volume: number; ritase: number }[]
  fleets: {
    fleetId: string
    loaderUnitId: string | null
    ritase: number
    queueLoadS: number
    loadS: number
    haulS: number
    queueDumpS: number
    dumpS: number
    returnS: number
    totalS: number
  }[]
  constraints: { kind: string; hours: number; label: string }[]
}

const MAT = { OB: { label: 'Produksi OB', unit: 'BCM' }, COAL: { label: 'Batubara', unit: 'ton' } } as const

function Hero({
  label,
  actual,
  target,
  unit,
}: {
  label: string
  actual: number
  target: number
  unit: string
}) {
  const pct = target > 0 ? actual / target : null
  return (
    <section className="flex flex-col gap-2 rounded-control border border-line bg-surface-1 p-5">
      <h2 className="text-ui text-ink-2">{label}</h2>
      <p className="tabular flex items-baseline gap-2">
        <span className="stretch-condensed text-hero font-semibold text-ink">{fmtNumber(actual)}</span>
        <span className="text-section text-ink-2">{unit}</span>
      </p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full bg-chart-1" style={{ width: `${Math.min(100, (pct ?? 0) * 100)}%` }} />
      </div>
      <p className="tabular text-dense text-ink-2">
        {fmtPct(pct)} dari target {fmtNumber(target)} {unit}
      </p>
    </section>
  )
}

function Kpi({
  label,
  value,
  sub,
  good,
}: {
  label: string
  value: string
  sub: string
  good: boolean | null
}) {
  return (
    <section className="flex flex-col gap-1 rounded-control border border-line bg-surface-1 p-4">
      <h2 className="text-dense text-ink-2">{label}</h2>
      <p className="stretch-condensed tabular text-kpi font-semibold text-ink">{value}</p>
      <p
        className={cn(
          'text-label',
          good === null ? 'text-ink-3' : good ? 'text-st-operating' : 'text-sev-serious',
        )}
      >
        {sub}
      </p>
    </section>
  )
}

export function OverviewView() {
  const [period, setPeriod] = useState<PeriodPreset>('today')
  const q = useQuery({
    queryKey: ['overview', period],
    queryFn: () => api<Overview>(`/api/reports/overview?period=${period}`),
    refetchInterval: 30_000,
  })
  const d = q.data

  // per jam untuk periode pendek, per hari untuk periode panjang
  const series = useMemo(() => {
    if (!d) return { labels: [] as string[], ob: [] as number[], coal: [] as number[], daily: false }
    const daily = !['shift', 'today'].includes(d.period.preset)
    const map = new Map<string, { ob: number; coal: number; t: number }>()
    for (const h of d.hourly) {
      const date = new Date(h.hour)
      const key = daily ? fmtDateShort(date) : fmtTime(date)
      const cur = map.get(key) ?? { ob: 0, coal: 0, t: date.getTime() }
      if (h.materialCode === 'OB') cur.ob += h.volume
      else cur.coal += h.volume
      map.set(key, cur)
    }
    const entries = [...map.entries()].sort((a, b) => a[1].t - b[1].t)
    return {
      labels: entries.map((e) => e[0]),
      ob: entries.map((e) => Math.round(e[1].ob)),
      coal: entries.map((e) => Math.round(e[1].coal)),
      daily,
    }
  }, [d])

  const obTarget = d?.production.find((p) => p.materialCode === 'OB')?.target ?? 0
  const buildProduction = useCallback(
    (c: ThemeColors) => {
      const perBucket = series.daily ? 25_000 : 12_500 / 12
      return {
        tooltip: { trigger: 'axis' },
        legend: { data: ['OB (BCM)', 'Batubara (ton)'] },
        xAxis: { type: 'category', data: series.labels },
        yAxis: { type: 'value' },
        series: [
          {
            name: 'OB (BCM)',
            type: 'bar',
            data: series.ob,
            barMaxWidth: 28,
            markLine: {
              symbol: 'none',
              lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
              label: { formatter: 'Target', color: c['ink-2'], position: 'insideEndTop' },
              data: [{ yAxis: Math.round(perBucket) }],
            },
          },
          { name: 'Batubara (ton)', type: 'bar', data: series.coal, barMaxWidth: 28 },
        ],
      }
    },
    [series],
  )

  const buildFleetCt = useCallback(
    (c: ThemeColors) => {
      const fleets = d?.fleets ?? []
      const names = fleets.map((f) => f.loaderUnitId ?? f.fleetId)
      const m = (k: keyof Overview['fleets'][number]) =>
        fleets.map((f) => Math.round(((f[k] as number) / 60) * 10) / 10)
      // fase produktif satu rampa biru (muat paling pekat, kembali paling terang), antri pakai warna delay
      const blue = (o: number) => ({ color: c['chart-1'], opacity: o / 100 })
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${fmtNumber(v, 1)} mnt` },
        legend: { data: ['Antri muat', 'Muat', 'Angkut', 'Antri buang', 'Buang', 'Kembali'] },
        grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
        xAxis: { type: 'value', name: 'menit' },
        yAxis: { type: 'category', data: names },
        series: [
          {
            name: 'Antri muat',
            type: 'bar',
            stack: 'ct',
            data: m('queueLoadS'),
            itemStyle: { color: c['st-delay'], borderRadius: 0 },
          },
          {
            name: 'Muat',
            type: 'bar',
            stack: 'ct',
            data: m('loadS'),
            itemStyle: { ...blue(100), borderRadius: 0 },
          },
          {
            name: 'Angkut',
            type: 'bar',
            stack: 'ct',
            data: m('haulS'),
            itemStyle: { ...blue(80), borderRadius: 0 },
          },
          {
            name: 'Antri buang',
            type: 'bar',
            stack: 'ct',
            data: m('queueDumpS'),
            itemStyle: { color: c['st-delay'], opacity: 0.6, borderRadius: 0 },
          },
          {
            name: 'Buang',
            type: 'bar',
            stack: 'ct',
            data: m('dumpS'),
            itemStyle: { ...blue(62), borderRadius: 0 },
          },
          {
            name: 'Kembali',
            type: 'bar',
            stack: 'ct',
            data: m('returnS'),
            itemStyle: { ...blue(45), borderRadius: [0, 4, 4, 0] },
          },
        ],
      }
    },
    [d],
  )

  const buildRitase = useCallback(
    () => ({
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: (d?.fleets ?? []).map((f) => f.loaderUnitId ?? f.fleetId) },
      yAxis: { type: 'value', name: 'rit' },
      series: [
        { name: 'Ritase', type: 'bar', data: (d?.fleets ?? []).map((f) => f.ritase), barMaxWidth: 36 },
      ],
    }),
    [d],
  )

  const buildTime = useCallback(
    (c: ThemeColors) => {
      const rows = d?.timeByClass ?? []
      const pct = (r: (typeof rows)[number], k: string) => {
        const total = ['operating', 'delay', 'standby', 'breakdown', 'maintenance'].reduce(
          (a, s) => a + (r.seconds[s] ?? 0),
          0,
        )
        return total > 0 ? Math.round(((r.seconds[k] ?? 0) / total) * 1000) / 10 : 0
      }
      const s = (name: string, key: string, color: string) => ({
        name,
        type: 'bar',
        stack: 't',
        data: rows.map((r) =>
          key === 'breakdown' ? pct(r, 'breakdown') + pct(r, 'maintenance') : pct(r, key),
        ),
        itemStyle: { color, borderRadius: 0 },
      })
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${fmtNumber(v, 1)}%` },
        legend: { data: ['Operasi', 'Delay', 'Standby', 'Breakdown'] },
        grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
        xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
        yAxis: { type: 'category', data: rows.map((r) => CLASS_LABEL[r.cls] ?? r.cls) },
        series: [
          s('Operasi', 'operating', c['st-operating']),
          s('Delay', 'delay', c['st-delay']),
          s('Standby', 'standby', c['st-standby']),
          s('Breakdown', 'breakdown', c['st-breakdown']),
        ],
      }
    },
    [d],
  )

  return (
    <PageBody>
      <PageHeader
        title="Ringkasan"
        description={
          d
            ? `Produksi, ketersediaan alat, dan BBM. ${d.period.label}.`
            : 'Produksi, ketersediaan alat, dan BBM dibanding target.'
        }
        actions={
          <PeriodFilter value={period} onChange={setPeriod} options={['shift', 'today', '7d', 'mtd']} />
        }
      />
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : q.isError || !d ? (
        <ErrorState message={q.error?.message ?? 'Ringkasan gagal dimuat'} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            {d.production.map((p) => (
              <Hero
                key={p.materialCode}
                label={MAT[p.materialCode as 'OB' | 'COAL'].label}
                actual={p.actual}
                target={p.target}
                unit={MAT[p.materialCode as 'OB' | 'COAL'].unit}
              />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-4 lg:grid-cols-7">
            <Kpi
              label="Stripping ratio"
              value={fmtNumber(d.stripRatio, 2)}
              sub={`Rencana ${fmtNumber(d.stripRatioPlan, 2)} BCM/ton`}
              good={null}
            />
            <Kpi
              label="Fuel ratio OB"
              value={fmtNumber(d.fuelRatio.OB, 2)}
              sub={`L/BCM, target ${fmtNumber(d.fuelRatioTarget.OB, 2)}`}
              good={d.fuelRatio.OB != null ? d.fuelRatio.OB <= (d.fuelRatioTarget.OB ?? 1) * 1.05 : null}
            />
            <Kpi
              label="Fuel ratio batubara"
              value={fmtNumber(d.fuelRatio.COAL, 2)}
              sub={`L/ton, target ${fmtNumber(d.fuelRatioTarget.COAL, 2)}`}
              good={
                d.fuelRatio.COAL != null ? d.fuelRatio.COAL <= (d.fuelRatioTarget.COAL ?? 1) * 1.05 : null
              }
            />
            {(['PA', 'MA', 'UA', 'EU'] as const).map((k) => (
              <Kpi
                key={k}
                label={k}
                value={fmtPct(d.timeModel[k])}
                sub={`Target ${d.availabilityTarget[k]}%`}
                good={
                  d.timeModel[k] != null ? (d.timeModel[k] as number) * 100 >= d.availabilityTarget[k] : null
                }
              />
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <Chart
                title={series.daily ? 'Produksi per hari' : 'Produksi per jam'}
                build={buildProduction}
                table={{
                  columns: [series.daily ? 'Tanggal' : 'Jam', 'OB (BCM)', 'Batubara (ton)'],
                  rows: series.labels.map((l, i) => [l, fmtNumber(series.ob[i]), fmtNumber(series.coal[i])]),
                }}
              />
            </section>
            <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
              <h2 className="text-section font-semibold text-ink">5 kendala teratas</h2>
              {d.constraints.length === 0 ? (
                <p className="text-dense text-ink-2">Belum ada kendala berarti di periode ini.</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {d.constraints.map((k, i) => (
                    <li key={k.label} className="flex items-start gap-3 text-ui text-ink">
                      <span className="tabular flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-3 text-label font-semibold">
                        {i + 1}
                      </span>
                      <span className="flex items-center gap-2">
                        {k.kind === 'breakdown' ? (
                          <TriangleAlert className="size-4 text-st-breakdown" aria-hidden />
                        ) : null}
                        {k.label}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-auto text-label text-ink-3">
                Target OB periode ini {fmtNumber(obTarget)} BCM.
              </p>
            </section>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <Chart
                title="Cycle time per fleet"
                build={buildFleetCt}
                table={{
                  columns: ['Fleet', 'Antri muat', 'Muat', 'Angkut', 'Antri buang', 'Buang', 'Kembali'],
                  rows: d.fleets.map((f) => [
                    f.loaderUnitId ?? f.fleetId,
                    ...[f.queueLoadS, f.loadS, f.haulS, f.queueDumpS, f.dumpS, f.returnS].map((s) =>
                      fmtNumber(s / 60, 1),
                    ),
                  ]),
                }}
              />
            </section>
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <Chart
                title="Ritase per fleet"
                build={buildRitase}
                table={{
                  columns: ['Fleet', 'Ritase'],
                  rows: d.fleets.map((f) => [f.loaderUnitId ?? f.fleetId, fmtNumber(f.ritase)]),
                }}
              />
            </section>
          </div>
          <section className="rounded-control border border-line bg-surface-1 p-4">
            <Chart
              title="Distribusi waktu unit per kelas alat"
              build={buildTime}
              height={300}
              table={{
                columns: ['Kelas', 'PA', 'MA', 'UA', 'EU'],
                rows: d.timeByClass.map((r) => [
                  CLASS_LABEL[r.cls] ?? r.cls,
                  fmtPct(r.model.PA, 1),
                  fmtPct(r.model.MA, 1),
                  fmtPct(r.model.UA, 1),
                  fmtPct(r.model.EU, 1),
                ]),
              }}
            />
          </section>
        </>
      )}
    </PageBody>
  )
}

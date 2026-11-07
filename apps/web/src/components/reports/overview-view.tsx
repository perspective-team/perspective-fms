'use client'

import { fmtDateShort, fmtNumber, fmtPct, fmtTime, fuelRatioUnit, primaryWaste, unitLabel } from '@fms/domain'
import type { MaterialColor, MaterialKind, MaterialUnit } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { chartColor, MATERIAL_BG } from '@/lib/materials'
import { CLASS_LABEL } from '@/lib/status'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

type TM = { PA: number | null; MA: number | null; UA: number | null; EU: number | null }
type Overview = {
  period: { label: string; from: string; to: string; preset: string }
  production: {
    materialCode: string
    name: string
    unit: MaterialUnit
    kind: MaterialKind
    color: MaterialColor
    actual: number
    target: number
    targetPerHour: number | null
    ritase: number
  }[]
  stripRatio: number | null
  stripRatioPlan: number
  fuelRatio: Record<string, number | null>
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

const seriesName = (m: Overview['production'][number]) => `${m.name} (${unitLabel(m.unit)})`
/** Baris produksi dari API sudah urut sort material, jadi posisi = urutan. */
const wasteOf = (rows: Overview['production']) =>
  primaryWaste(rows.map((p, i) => ({ ...p, code: p.materialCode, sort: i })))

function Hero({
  label,
  actual,
  target,
  unit,
  bar,
}: {
  label: string
  actual: number
  target: number
  unit: string
  bar: string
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
        <div className={cn('h-full', bar)} style={{ width: `${Math.min(100, (pct ?? 0) * 100)}%` }} />
      </div>
      <p className="tabular text-dense text-ink-2">
        {tr('{0} dari target {1} {2}', fmtPct(pct), fmtNumber(target), unit)}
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
    const mats = d?.production ?? []
    if (!d) return { labels: [] as string[], values: [] as number[][], mats, daily: false }
    const daily = !['shift', 'today'].includes(d.period.preset)
    const idx = new Map(mats.map((m, i) => [m.materialCode, i]))
    const map = new Map<string, { v: number[]; t: number }>()
    for (const h of d.hourly) {
      const i = idx.get(h.materialCode)
      if (i === undefined) continue
      const date = new Date(h.hour)
      const key = daily ? fmtDateShort(date) : fmtTime(date)
      const cur = map.get(key) ?? { v: mats.map(() => 0), t: date.getTime() }
      cur.v[i] = (cur.v[i] ?? 0) + h.volume
      map.set(key, cur)
    }
    const entries = [...map.entries()].sort((a, b) => a[1].t - b[1].t)
    return {
      labels: entries.map((e) => e[0]),
      // values[material][bucket]
      values: mats.map((_, i) => entries.map((e) => Math.round(e[1].v[i] ?? 0))),
      mats,
      daily,
    }
  }, [d])

  const waste = d ? wasteOf(d.production) : null
  const buildProduction = useCallback(
    (c: ThemeColors) => {
      const wasteCode = wasteOf(series.mats)?.code
      return {
        tooltip: { trigger: 'axis' },
        legend: { data: series.mats.map(seriesName) },
        xAxis: { type: 'category', data: series.labels },
        yAxis: { type: 'value' },
        series: series.mats.map((m, i) => {
          const perBucket =
            m.materialCode === wasteCode && m.targetPerHour != null
              ? series.daily
                ? m.targetPerHour * 24
                : m.targetPerHour
              : null
          return {
            name: seriesName(m),
            type: 'bar',
            data: series.values[i] ?? [],
            barMaxWidth: 28,
            itemStyle: { color: chartColor(c, m.color) },
            ...(perBucket != null
              ? {
                  markLine: {
                    symbol: 'none',
                    lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
                    label: {
                      formatter: tr('Target {0}', m.name),
                      color: c['ink-2'],
                      position: 'insideEndTop',
                    },
                    data: [{ yAxis: Math.round(perBucket) }],
                  },
                }
              : {}),
          }
        }),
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
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => tr('{0} mnt', fmtNumber(v, 1)) },
        legend: {
          data: [tr('Antri muat'), tr('Muat'), tr('Angkut'), tr('Antri buang'), tr('Buang'), tr('Kembali')],
        },
        grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
        xAxis: { type: 'value', name: tr('menit') },
        yAxis: { type: 'category', data: names },
        series: [
          {
            name: tr('Antri muat'),
            type: 'bar',
            stack: 'ct',
            data: m('queueLoadS'),
            itemStyle: { color: c['st-delay'], borderRadius: 0 },
          },
          {
            name: tr('Muat'),
            type: 'bar',
            stack: 'ct',
            data: m('loadS'),
            itemStyle: { ...blue(100), borderRadius: 0 },
          },
          {
            name: tr('Angkut'),
            type: 'bar',
            stack: 'ct',
            data: m('haulS'),
            itemStyle: { ...blue(80), borderRadius: 0 },
          },
          {
            name: tr('Antri buang'),
            type: 'bar',
            stack: 'ct',
            data: m('queueDumpS'),
            itemStyle: { color: c['st-delay'], opacity: 0.6, borderRadius: 0 },
          },
          {
            name: tr('Buang'),
            type: 'bar',
            stack: 'ct',
            data: m('dumpS'),
            itemStyle: { ...blue(62), borderRadius: 0 },
          },
          {
            name: tr('Kembali'),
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
      yAxis: { type: 'value', name: tr('rit') },
      series: [
        { name: tr('Ritase'), type: 'bar', data: (d?.fleets ?? []).map((f) => f.ritase), barMaxWidth: 36 },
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
        legend: { data: [tr('Operasi'), 'Delay', 'Standby', 'Breakdown'] },
        grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
        xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
        yAxis: { type: 'category', data: rows.map((r) => CLASS_LABEL[r.cls] ?? r.cls) },
        series: [
          s(tr('Operasi'), 'operating', c['st-operating']),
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
        title={tr('Ringkasan')}
        description={
          d
            ? tr('Produksi, ketersediaan alat, dan BBM. {0}.', d.period.label)
            : tr('Produksi, ketersediaan alat, dan BBM dibanding target.')
        }
        actions={
          <PeriodFilter value={period} onChange={setPeriod} options={['shift', 'today', '7d', 'mtd']} />
        }
      />
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : q.isError || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Ringkasan gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {d.production.length === 0 ? (
            <EmptyState
              title={tr('Belum ada produksi di periode ini')}
              description={tr(
                'Angka muncul begitu ritase pertama tercatat atau target shift diisi di Pengaturan.',
              )}
            />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
              {d.production.map((p) => (
                <Hero
                  key={p.materialCode}
                  label={tr('Produksi {0}', p.name)}
                  actual={p.actual}
                  target={p.target}
                  unit={unitLabel(p.unit)}
                  bar={MATERIAL_BG[p.color]}
                />
              ))}
            </div>
          )}
          <div className="grid grid-cols-3 gap-4 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
            <Kpi
              label="Stripping ratio"
              value={fmtNumber(d.stripRatio, 2)}
              sub={tr(
                'Rencana {0} {1}',
                fmtNumber(d.stripRatioPlan, 2),
                `BCM/${unitLabel(d.production.find((p) => p.kind === 'product')?.unit ?? 'TON')}`,
              )}
              good={null}
            />
            {d.production.map((p) => {
              const fr = d.fuelRatio[p.materialCode] ?? null
              const target = d.fuelRatioTarget[p.materialCode]
              return (
                <Kpi
                  key={p.materialCode}
                  label={tr('Fuel ratio {0}', p.name)}
                  value={fmtNumber(fr, 2)}
                  sub={
                    target != null
                      ? tr('{0}, target {1}', fuelRatioUnit(p.unit), fmtNumber(target, 2))
                      : tr('{0}, belum ada target', fuelRatioUnit(p.unit))
                  }
                  good={fr != null && target != null ? fr <= target * 1.05 : null}
                />
              )
            })}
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
                title={series.daily ? tr('Produksi per hari') : tr('Produksi per jam')}
                build={buildProduction}
                table={{
                  columns: [series.daily ? tr('Tanggal') : tr('Jam'), ...series.mats.map(seriesName)],
                  rows: series.labels.map((l, i) => [l, ...series.values.map((v) => fmtNumber(v[i] ?? 0))]),
                }}
              />
            </section>
            <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
              <h2 className="text-section font-semibold text-ink">{tr('5 kendala teratas')}</h2>
              {d.constraints.length === 0 ? (
                <p className="text-dense text-ink-2">{tr('Belum ada kendala berarti di periode ini.')}</p>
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
              {waste ? (
                <p className="mt-auto text-label text-ink-3">
                  {tr(
                    'Target {0} periode ini {1} {2}.',
                    waste.name,
                    fmtNumber(waste.target),
                    unitLabel(waste.unit),
                  )}
                </p>
              ) : null}
            </section>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <Chart
                title={tr('Cycle time per fleet')}
                build={buildFleetCt}
                table={{
                  columns: [
                    'Fleet',
                    tr('Antri muat'),
                    tr('Muat'),
                    tr('Angkut'),
                    tr('Antri buang'),
                    tr('Buang'),
                    tr('Kembali'),
                  ],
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
                title={tr('Ritase per fleet')}
                build={buildRitase}
                table={{
                  columns: ['Fleet', tr('Ritase')],
                  rows: d.fleets.map((f) => [f.loaderUnitId ?? f.fleetId, fmtNumber(f.ritase)]),
                }}
              />
            </section>
          </div>
          <section className="rounded-control border border-line bg-surface-1 p-4">
            <Chart
              title={tr('Distribusi waktu unit per kelas alat')}
              build={buildTime}
              height={300}
              table={{
                columns: [tr('Kelas'), 'PA', 'MA', 'UA', 'EU'],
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

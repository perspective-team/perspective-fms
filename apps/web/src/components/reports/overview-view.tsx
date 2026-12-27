'use client'

import {
  fmtDateShort,
  fmtNumber,
  fmtPct,
  fmtQty,
  fmtTime,
  fuelRatioUnit,
  primaryWaste,
  unitLabel,
} from '@fms/domain'
import type { MaterialColor, MaterialKind, MaterialUnit } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { chartColor, MATERIAL_BG } from '@/lib/materials'
import { type PeriodValue, periodKey, periodParams } from '@/lib/period-range'
import { failed } from '@/lib/query-client'
import { CLASS_LABEL } from '@/lib/status'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import {
  ActionDialog,
  type ActionDialogState,
  ActionsSection,
  ParetoActions,
  useCorrectiveActions,
} from './corrective-actions'
import {
  HaulPills,
  type HaulReport,
  HaulTabs,
  type HaulView,
  MissingPlan,
  PlanTimeline,
  PlanVsActualCharts,
  TON_KM,
  useHaulAvailable,
} from './haul-section'
import { MonthlyPlan } from './monthly-plan'

type TM = { PA: number | null; UA: number | null; EU: number | null; EWH: number }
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
  availabilityTarget: { PA: number; UA: number; EU: number }
  timeModel: TM
  timeByClass: { cls: string; seconds: Record<string, number>; model: TM }[]
  /** jam hujan di periode (detik), standby di jam ini tidak menurunkan UA */
  rainS: number
  hourly: { hour: string; materialCode: string; volume: number; ritase: number }[]
  fleets: {
    fleetId: string
    fleetName: string
    ritase: number
    queueLoadS: number
    loadS: number
    haulS: number
    queueDumpS: number
    dumpS: number
    returnS: number
    totalS: number
  }[]
  fleetHourly: { hour: string; fleetId: string; ritase: number }[]
  constraints: { label: string; key: string | null; hours: number; cumPct: number }[]
  unitModels: ({ unitId: string; cls: string } & TM)[]
  fuel: { totalL: number; units: { unitId: string; cls: string; usedL: number }[] }
  /** null = site tanpa kelompok hauling internal/eksternal */
  haul: HaulReport | null
}

/** Grafik per jam kalau rentangnya paling lama satu hari produksi (bisa 25 jam di hari ganti jadwal), selain itu per hari. */
const isShortPeriod = (p: Overview['period']) => Date.parse(p.to) - Date.parse(p.from) <= 26 * 3_600_000

type Detail = {
  title: string
  description: string
  rows: { unitId: string; cls: string; value: string; bad: boolean }[]
}

/** Rincian per unit di balik kartu KPI (urut dari yang paling menarik angka gabungannya). */
function DetailDialog({ detail, onClose }: { detail: Detail | null; onClose: () => void }) {
  return (
    <Dialog open={detail !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-section">{detail?.title}</DialogTitle>
          <DialogDescription>{detail?.description}</DialogDescription>
        </DialogHeader>
        {detail && detail.rows.length === 0 ? (
          <p className="text-dense text-ink-2">{tr('Belum ada data unit di periode ini.')}</p>
        ) : (
          <div className="min-h-0 overflow-auto rounded-control border border-line">
            <table className="w-full text-dense">
              <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                <tr className="border-b border-line">
                  <th className="px-3 py-1.5 text-left font-medium">Unit</th>
                  <th className="px-3 py-1.5 text-left font-medium">{tr('Kelas')}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{detail?.title}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {detail?.rows.map((r) => (
                  <tr key={r.unitId}>
                    <td className="px-3 py-1.5 font-semibold text-ink">{r.unitId}</td>
                    <td className="px-3 py-1.5 text-ink-2">{CLASS_LABEL[r.cls] ?? r.cls}</td>
                    <td
                      className={cn(
                        'tabular px-3 py-1.5 text-right',
                        r.bad ? 'font-semibold text-sev-serious' : 'text-ink',
                      )}
                    >
                      {r.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Definisi singkat kartu model waktu (03-domain bagian 3). */
const MODEL_HINT = localized({
  PA: 'PA (Physical Availability): jam siap pakai (kerja + standby) dibagi total jam.',
  UA: 'UA (Use of Availability): jam kerja dibagi jam siap pakai. Standby saat hujan tidak dihitung.',
  EU: 'EU (Effective Utilization): jam kerja dibagi total jam.',
  EWH: 'EWH (Effective Working Hours): jam operasi unit produksi, tanpa delay, standby, dan perbaikan. Dasar produktivitas per jam.',
})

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
  hint,
  onOpen,
}: {
  label: string
  value: string
  sub: string
  good: boolean | null
  /** definisi singkat, tampil sebagai tooltip */
  hint?: string
  /** ada = kartu bisa diklik untuk rincian per unit */
  onOpen?: () => void
}) {
  const body = (
    <>
      <h2 className="flex items-center justify-between gap-1 text-dense text-ink-2">
        {label}
        {onOpen ? <ChevronRight className="size-4 text-ink-3" aria-hidden /> : null}
      </h2>
      <p className="stretch-condensed tabular text-kpi font-semibold text-ink">{value}</p>
      <p
        className={cn(
          'text-label',
          good === null ? 'text-ink-3' : good ? 'text-st-operating' : 'text-sev-serious',
        )}
      >
        {sub}
      </p>
    </>
  )
  const cls = 'flex flex-col gap-1 rounded-control border border-line bg-surface-1 p-4 text-left'
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      title={hint ? `${hint} ${tr('Klik untuk lihat per unit.')}` : tr('Lihat per unit')}
      className={cn(cls, 'hover:border-accent-line/60 hover:bg-surface-2')}
    >
      {body}
    </button>
  ) : (
    <section className={cls} title={hint}>
      {body}
    </section>
  )
}

/** Kartu produksi, ritase, dan fuel ratio kelompok yang dibuka (tab Semua = gabungan). */
function HaulKpis({ groups }: { groups: HaulReport['groups'] }) {
  const total = (f: (g: HaulReport['groups'][number]) => number) => groups.reduce((a, g) => a + f(g), 0)
  const plans = groups.map((g) => g.production.plan.now)
  const plan = plans.includes(null) ? null : plans.reduce<number>((a, x) => a + (x ?? 0), 0)
  const actual = total((g) => g.production.actual)
  const tonKm = total((g) => g.tonKm)
  const ratio = tonKm > 0 ? total((g) => g.fuel.actual) / tonKm : null
  const target = groups.length === 1 ? (groups[0]?.fuelRatio.plan ?? null) : null
  return (
    <>
      <Kpi
        label={groups.length > 1 ? tr('Total diangkut (ton)') : tr('Produksi (ton)')}
        value={fmtNumber(actual)}
        sub={plan ? tr('{0} dari plan {1}', fmtPct(actual / plan), fmtNumber(plan)) : tr('Belum ada plan')}
        good={plan ? actual >= plan : null}
      />
      <Kpi label={tr('Ritase')} value={fmtNumber(total((g) => g.ritase))} sub={tr('rit')} good={null} />
      <Kpi
        label={`Fuel ratio (${TON_KM})`}
        value={fmtNumber(ratio, 3)}
        sub={
          target
            ? tr('Plan {0}', fmtNumber(target, 3))
            : groups.length > 1
              ? tr('Plan per kelompok di grafik')
              : tr('Belum ada plan')
        }
        good={ratio != null && target ? ratio <= target * 1.05 : null}
      />
    </>
  )
}

/**
 * Dua halaman dari data yang sama:
 * - `shift` = Ringkasan (Monitoring): KPI shift berjalan, produksi per jam, cycle time dan ritase per fleet.
 * - `performance` = Performance (Reporting): plan vs aktual, pencapaian per jam, pareto + tindakan perbaikan.
 */
export function OverviewView({ mode }: { mode: 'shift' | 'performance' }) {
  const report = mode === 'performance'
  const [period, setPeriod] = useState<PeriodValue>({ preset: report ? 'today' : 'shift' })
  const key = periodKey(period)
  const [haulView, setHaulView] = useState<HaulView>(report ? 'internal' : 'all')
  const q = useQuery({
    queryKey: ['overview', key, haulView],
    queryFn: () => api<Overview>(`/api/reports/overview?${key}&haul=${haulView}`),
    // rentang tanggal tetap (akhirnya tidak bergerak) dan mahal (13 query agregat): refresh 5 menit, shift/hari ini 30 detik
    refetchInterval: period.preset === 'custom' ? 300_000 : 30_000,
  })
  const d = q.data
  const haul = d?.haul ?? null
  const hasHaul = useHaulAvailable(d && d.haul !== null)

  // per jam untuk periode pendek, per hari untuk periode panjang
  const series = useMemo(() => {
    const mats = d?.production ?? []
    if (!d) return { labels: [] as string[], values: [] as number[][], mats, daily: false }
    const daily = !isShortPeriod(d.period)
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

  // plan EWH sampai saat ini; satu kelompok belum punya plan = tidak ditampilkan
  const ewhPlan = haul?.groups.length
    ? haul.groups.reduce<number | null>(
        (a, g) => (a === null || g.ewh.plan.now === null ? null : a + g.ewh.plan.now),
        0,
      )
    : null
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
      const names = fleets.map((f) => f.fleetName ?? f.fleetId)
      const m = (k: keyof Overview['fleets'][number]) =>
        fleets.map((f) => Math.round(((f[k] as number) / 60) * 10) / 10)
      // fase produktif satu rampa biru (muat paling pekat, kembali paling terang), antri pakai warna delay
      const blue = (o: number) => ({ color: c['chart-1'], opacity: o / 100 })
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => tr('{0} mnt', fmtNumber(v, 1)) },
        legend: {
          data: [
            tr('Queue loading'),
            tr('Loading'),
            tr('Travel load'),
            tr('Queue dump'),
            tr('Dumping'),
            tr('Travel empty'),
          ],
        },
        grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
        xAxis: { type: 'value', name: tr('menit'), nameLocation: 'middle', nameGap: 26 },
        yAxis: { type: 'category', data: names },
        series: [
          {
            name: tr('Queue loading'),
            type: 'bar',
            stack: 'ct',
            data: m('queueLoadS'),
            itemStyle: { color: c['st-delay'], borderRadius: 0 },
          },
          {
            name: tr('Loading'),
            type: 'bar',
            stack: 'ct',
            data: m('loadS'),
            itemStyle: { ...blue(100), borderRadius: 0 },
          },
          {
            name: tr('Travel load'),
            type: 'bar',
            stack: 'ct',
            data: m('haulS'),
            itemStyle: { ...blue(80), borderRadius: 0 },
          },
          {
            name: tr('Queue dump'),
            type: 'bar',
            stack: 'ct',
            data: m('queueDumpS'),
            itemStyle: { color: c['st-delay'], opacity: 0.6, borderRadius: 0 },
          },
          {
            name: tr('Dumping'),
            type: 'bar',
            stack: 'ct',
            data: m('dumpS'),
            itemStyle: { ...blue(62), borderRadius: 0 },
          },
          {
            name: tr('Travel empty'),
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

  // ritase per jam per fleet; periode panjang = rata-rata per jam jam-dinding (06-07 dst) per hari
  const ritase = useMemo(() => {
    if (!d) return { labels: [] as string[], fleets: [] as { name: string; values: number[] }[] }
    const short = isShortPeriod(d.period)
    const H = 3_600_000
    const from = Math.floor(new Date(d.period.from).getTime() / H) * H
    const to = new Date(d.period.to).getTime()
    const days = Math.max(1, Math.ceil((to - from) / 86_400_000))
    // semua jam tetap tampil (jam tanpa ritase = 0, bukan hilang dari sumbu)
    const n = short ? Math.min(24, Math.ceil((to - from) / H)) : 24
    const labels = Array.from({ length: n }, (_, i) => fmtTime(from + i * H))
    const idx = new Map(labels.map((l, i) => [l, i]))
    const name = (id: string) => d.fleets.find((f) => f.fleetId === id)?.fleetName ?? id
    const ids = [...new Set(d.fleetHourly.map((h) => h.fleetId))].sort()
    return {
      labels,
      fleets: ids.map((id) => {
        const values = labels.map(() => 0)
        for (const h of d.fleetHourly) {
          const i = idx.get(fmtTime(h.hour))
          if (h.fleetId === id && i !== undefined) values[i] = (values[i] ?? 0) + h.ritase
        }
        return { name: name(id), values: values.map((v) => (short ? v : Math.round((v / days) * 10) / 10)) }
      }),
    }
  }, [d])

  const buildRitase = useCallback(
    () => ({
      tooltip: { trigger: 'axis' },
      legend: { data: ritase.fleets.map((f) => f.name) },
      grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: ritase.labels },
      yAxis: { type: 'value', name: tr('rit/jam') },
      series: ritase.fleets.map((f) => ({ name: f.name, type: 'line', data: f.values, symbolSize: 5 })),
    }),
    [ritase],
  )

  const buildPareto = useCallback(
    (c: ThemeColors) => {
      const rows = d?.constraints ?? []
      return {
        tooltip: { trigger: 'axis' },
        grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          data: rows.map((r) => r.label),
          axisLabel: { interval: 0, rotate: 30, width: 110, overflow: 'truncate' },
        },
        yAxis: [
          { type: 'value', name: tr('jam') },
          { type: 'value', max: 100, axisLabel: { formatter: '{value}%' }, splitLine: { show: false } },
        ],
        series: [
          {
            name: tr('Jam'),
            type: 'bar',
            data: rows.map((r) => Math.round(r.hours * 10) / 10),
            barMaxWidth: 32,
            itemStyle: { color: c['st-delay'] },
            tooltip: { valueFormatter: (v: number) => tr('{0} jam', fmtNumber(v, 1)) },
          },
          {
            name: tr('Kumulatif'),
            type: 'line',
            yAxisIndex: 1,
            data: rows.map((r) => Math.round(r.cumPct * 1000) / 10),
            itemStyle: { color: c['chart-1'] },
            tooltip: { valueFormatter: (v: number) => `${fmtNumber(v, 1)}%` },
          },
        ],
      }
    },
    [d],
  )

  const [detail, setDetail] = useState<Detail | null>(null)
  const actions = useCorrectiveActions(report)
  const [actionDialog, setActionDialog] = useState<ActionDialogState | null>(null)
  const [actionFilter, setActionFilter] = useState<string | null>(null)
  const showActions = (key: string) => {
    setActionFilter(key)
    document.getElementById('tindakan')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const openEwh = () => {
    if (!d) return
    setDetail({
      title: 'EWH',
      description: tr(
        'EWH (jam operasi tanpa delay, standby, perbaikan) per unit produksi, dari yang paling rendah.',
      ),
      rows: d.unitModels
        .filter((u) => u.EWH > 0 || u.PA != null)
        .sort((a, b) => a.EWH - b.EWH)
        .map((u) => ({
          unitId: u.unitId,
          cls: u.cls,
          value: fmtQty(u.EWH / 3600, tr('jam'), 1),
          bad: false,
        })),
    })
  }
  const openModel = (k: 'PA' | 'UA') => {
    if (!d) return
    const target = d.availabilityTarget[k] / 100
    setDetail({
      title: k,
      description: tr(
        '{0} per unit produksi, dari yang paling rendah. Target {1}%.',
        k,
        d.availabilityTarget[k],
      ),
      rows: d.unitModels
        .filter((u) => u[k] != null)
        .sort((a, b) => (a[k] ?? 0) - (b[k] ?? 0))
        .map((u) => ({ unitId: u.unitId, cls: u.cls, value: fmtPct(u[k], 1), bad: (u[k] ?? 0) < target })),
    })
  }
  const openFuel = () => {
    if (!d) return
    setDetail({
      title: tr('Fuel (L)'),
      description: tr(
        'Fuel consumption per unit, dari yang paling banyak. Total {0} L.',
        fmtNumber(d.fuel.totalL),
      ),
      rows: d.fuel.units.map((u) => ({
        unitId: u.unitId,
        cls: u.cls,
        value: fmtNumber(u.usedL),
        bad: false,
      })),
    })
  }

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
        title={report ? 'Performance' : tr('Ringkasan')}
        description={
          report
            ? tr('Plan vs aktual, pencapaian per jam, dan pareto kendala.')
            : d
              ? tr('KPI shift: produksi, ketersediaan alat, dan fuel. {0}.', d.period.label)
              : tr('KPI shift: produksi, ketersediaan alat, dan fuel.')
        }
        actions={<PeriodRange value={period} onChange={setPeriod} />}
      />
      {/* tab ikut jawaban terakhir, jadi tidak hilang saat pindah tab */}
      {hasHaul ? <HaulTabs total value={haulView} onChange={setHaulView} /> : null}
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : failed(q) || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('{0} gagal dimuat', report ? 'Performance' : tr('Ringkasan'))}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {haul ? (
            <>
              <HaulPills groups={haul.groups} />
              <MissingPlan groups={haul.groups} />
            </>
          ) : d.production.length === 0 ? (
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
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
            {haul ? (
              <HaulKpis groups={haul.groups} />
            ) : (
              <>
                <Kpi
                  label="Stripping ratio"
                  value={fmtNumber(d.stripRatio, 2)}
                  sub={tr(
                    'Rencana {0} {1}',
                    fmtNumber(d.stripRatioPlan, 2),
                    `${unitLabel(d.production.find((p) => p.kind === 'waste')?.unit ?? 'BCM')}/${unitLabel(d.production.find((p) => p.kind === 'product')?.unit ?? 'TON')}`,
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
              </>
            )}
            <Kpi
              label="Fuel consumption"
              value={fmtQty(d.fuel.totalL, 'L')}
              sub={tr(
                '{0} unit',
                d.haul ? d.fuel.units.filter((u) => u.usedL > 0).length : d.fuel.units.length,
              )}
              good={null}
              onOpen={openFuel}
            />
            {(['PA', 'UA'] as const).map((k) => (
              <Kpi
                key={k}
                label={k}
                value={fmtPct(d.timeModel[k])}
                sub={
                  k === 'UA' && d.rainS > 0
                    ? tr('Target {0}%, hujan {1} jam', d.availabilityTarget[k], fmtNumber(d.rainS / 3600, 1))
                    : `Target ${d.availabilityTarget[k]}%`
                }
                good={
                  d.timeModel[k] != null ? (d.timeModel[k] as number) * 100 >= d.availabilityTarget[k] : null
                }
                hint={MODEL_HINT[k]}
                onOpen={() => openModel(k)}
              />
            ))}
            <Kpi
              label="EWH"
              value={fmtQty(d.timeModel.EWH / 3600, tr('jam'))}
              sub={
                ewhPlan != null
                  ? tr('Plan {0}', fmtQty(ewhPlan, tr('jam')))
                  : tr(
                      'Rata-rata {0} jam per unit',
                      fmtNumber(d.timeModel.EWH / 3600 / Math.max(1, d.unitModels.length), 1),
                    )
              }
              good={null}
              hint={MODEL_HINT.EWH}
              onOpen={openEwh}
            />
          </div>
          {haul && report ? (
            <>
              <PlanVsActualCharts groups={haul.groups} />
              <PlanTimeline report={haul} />
              <MonthlyPlan groups={haul.groups.map((g) => g.group)} />
            </>
          ) : null}
          <DetailDialog detail={detail} onClose={() => setDetail(null)} />
          <ActionDialog state={actionDialog} onClose={() => setActionDialog(null)} />
          {/* kiri: produksi + distribusi waktu ditumpuk supaya tingginya sejajar kolom Pareto */}
          <div
            className={cn(
              'grid grid-cols-1 items-start gap-4',
              report && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]',
            )}
          >
            <div className={report ? 'flex flex-col gap-4' : 'grid grid-cols-1 gap-4 xl:grid-cols-2'}>
              {haul && report ? null : (
                <section className="rounded-control border border-line bg-surface-1 p-4">
                  <Chart
                    title={
                      haul?.view === 'all'
                        ? series.daily
                          ? tr('Total diangkut per hari')
                          : tr('Total diangkut per jam')
                        : series.daily
                          ? tr('Produksi per hari')
                          : tr('Produksi per jam')
                    }
                    build={buildProduction}
                    table={{
                      columns: [series.daily ? tr('Tanggal') : tr('Jam'), ...series.mats.map(seriesName)],
                      rows: series.labels.map((l, i) => [
                        l,
                        ...series.values.map((v) => fmtNumber(v[i] ?? 0)),
                      ]),
                    }}
                  />
                </section>
              )}
              <section className="rounded-control border border-line bg-surface-1 p-4">
                <Chart
                  title={tr('Distribusi waktu unit per kelas alat')}
                  build={buildTime}
                  height={haul && report ? 460 : 260}
                  table={{
                    columns: [tr('Kelas'), 'PA', 'UA'],
                    rows: d.timeByClass.map((r) => [
                      CLASS_LABEL[r.cls] ?? r.cls,
                      fmtPct(r.model.PA, 1),
                      fmtPct(r.model.UA, 1),
                    ]),
                  }}
                />
              </section>
            </div>
            {report ? (
              <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
                {d.constraints.length === 0 ? (
                  <>
                    <h2 className="text-section font-semibold text-ink">{tr('Pareto kendala')}</h2>
                    <p className="text-dense text-ink-2">{tr('Belum ada kendala berarti di periode ini.')}</p>
                  </>
                ) : (
                  <Chart
                    title={tr('Pareto kendala')}
                    build={buildPareto}
                    table={{
                      columns: [tr('Kendala'), tr('Jam'), tr('Kumulatif')],
                      rows: d.constraints.map((k) => [k.label, fmtNumber(k.hours, 1), fmtPct(k.cumPct, 1)]),
                    }}
                  />
                )}
                <ParetoActions
                  rows={d.constraints}
                  actions={actions.data}
                  onShow={showActions}
                  onAdd={(row) =>
                    row.key &&
                    setActionDialog({
                      mode: 'create',
                      row: { ...row, key: row.key },
                      period: periodParams(period),
                      periodLabel: d.period.label,
                    })
                  }
                />
                {waste && !haul ? (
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
            ) : null}
          </div>
          {report ? (
            <ActionsSection
              filterKey={actionFilter}
              onClearFilter={() => setActionFilter(null)}
              onEdit={(action) => setActionDialog({ mode: 'edit', action })}
            />
          ) : null}
          {report ? null : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <section className="rounded-control border border-line bg-surface-1 p-4">
                <Chart
                  title={tr('Cycle time per fleet')}
                  build={buildFleetCt}
                  table={{
                    columns: [
                      'Fleet',
                      tr('Queue loading'),
                      tr('Loading'),
                      tr('Travel load'),
                      tr('Queue dump'),
                      tr('Dumping'),
                      tr('Travel empty'),
                    ],
                    rows: d.fleets.map((f) => [
                      f.fleetName ?? f.fleetId,
                      ...[f.queueLoadS, f.loadS, f.haulS, f.queueDumpS, f.dumpS, f.returnS].map((s) =>
                        fmtNumber(s / 60, 1),
                      ),
                    ]),
                  }}
                />
              </section>
              <section className="rounded-control border border-line bg-surface-1 p-4">
                <Chart
                  title={
                    series.daily
                      ? tr('Ritase per jam per fleet (rata-rata per hari)')
                      : tr('Ritase per jam per fleet')
                  }
                  build={buildRitase}
                  table={{
                    columns: [tr('Jam'), ...ritase.fleets.map((f) => f.name)],
                    rows: ritase.labels.map((l, i) => [
                      l,
                      ...ritase.fleets.map((f) => fmtNumber(f.values[i] ?? 0, series.daily ? 1 : 0)),
                    ]),
                  }}
                />
              </section>
            </div>
          )}
        </>
      )}
    </PageBody>
  )
}

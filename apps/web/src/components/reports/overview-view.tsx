'use client'

import {
  daysWithHour,
  fmtDateShort,
  fmtNumber,
  fmtPct,
  fmtQty,
  fmtTime,
  fuelRatioUnit,
  primaryWaste,
  unitLabel,
} from '@fms/domain'
import type { HaulType, MaterialColor, MaterialKind, MaterialUnit } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Info, TriangleAlert } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { HAUL_TYPE_LABEL } from '@/lib/haul-plan'
import { haulTabs, pickHaulTab } from '@/lib/haul-tab'
import { localized, tr } from '@/lib/i18n'
import { chartColor, MATERIAL_BG } from '@/lib/materials'
import { type PeriodValue, periodKey, periodParams } from '@/lib/period-range'
import { failed } from '@/lib/query-client'
import { useSiteRouter } from '@/lib/site-router'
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
import { MonthlyPlan } from './monthly-plan'

type TM = { PA: number | null; UA: number | null; EU: number | null; EWH: number }
type Overview = {
  period: { label: string; from: string; to: string; preset: string }
  /** ritase yang area dumping-nya belum punya jenis hauling */
  unclassified: number
  /** site memakai jenis hauling: angka seluruh site ditulis sebagai total diangkut, bukan produksi */
  split: boolean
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
  /** sumbu grafik: `slots` = awal tiap batang (jam, atau hari kalau `daily`), `hours` = jam untuk ritase per fleet */
  chart: { daily: boolean; slots: string[]; hours: string[] }
  /** `slot` = urutan batang di `chart.slots` */
  hourly: { slot: number; materialCode: string; volume: number; ritase: number }[]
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
  /** `slot` = urutan di `chart.hours` */
  fleetHourly: { slot: number; fleetId: string; ritase: number }[]
  constraints: { label: string; key: string | null; hours: number; cumPct: number }[]
  unitModels: ({ unitId: string; cls: string } & TM)[]
  fuel: { totalL: number; units: { unitId: string; cls: string; usedL: number }[] }
}

/** Nilai awal tiap batang: 0, atau null (tanpa angka) untuk jam yang belum mulai. */
const emptySlots = (starts: string[], to: string): (number | null)[] => starts.map((t) => (t < to ? 0 : null))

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
  plan,
  ritase,
  unit,
  bar,
}: {
  label: string
  actual: number
  /** null = tidak ada pembanding (tab jenis hauling tanpa plan), yang tampil jumlah ritasenya */
  target: number | null
  /** pembandingnya plan bulanan, bukan target shift */
  plan: boolean
  ritase: number
  unit: string
  bar: string
}) {
  const pct = target ? actual / target : null
  return (
    <section className="flex flex-col gap-2 rounded-control border border-line bg-surface-1 p-5">
      <h2 className="text-ui text-ink-2">{label}</h2>
      <p className="tabular flex items-baseline gap-2">
        <span className="stretch-condensed text-hero font-semibold text-ink">{fmtNumber(actual)}</span>
        <span className="text-section text-ink-2">{unit}</span>
      </p>
      {target === null ? (
        <p className="tabular text-dense text-ink-2">{tr('{0} ritase', fmtNumber(ritase))}</p>
      ) : (
        <>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className={cn('h-full', bar)} style={{ width: `${Math.min(100, (pct ?? 0) * 100)}%` }} />
          </div>
          <p className="tabular text-dense text-ink-2">
            {plan
              ? tr('{0} dari plan {1} {2}', fmtPct(pct), fmtNumber(target), unit)
              : tr('{0} dari target {1} {2}', fmtPct(pct), fmtNumber(target), unit)}
          </p>
        </>
      )}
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

/** Data satu tab. Dipakai kepala halaman (label periode) dan isi tab: kuncinya sama, jadi cuma satu permintaan. */
function useOverview(period: PeriodValue, haulType: HaulType | null) {
  const key = periodKey(period) + (haulType ? `&haul=${haulType}` : '')
  return useQuery({
    queryKey: ['overview', key],
    queryFn: () => api<Overview>(`/api/reports/overview?${key}`),
    // rentang tanggal tetap (akhirnya tidak bergerak) dan mahal (13 query agregat): refresh 5 menit, shift/hari ini 30 detik
    refetchInterval: period.preset === 'custom' || period.preset === 'day' ? 300_000 : 30_000,
  })
}

/** Halaman Ringkasan. `haulTypes` = jenis hauling yang dipakai site (kosong = tanpa tab). Tab disimpan di `?tab=`. */
export function OverviewView({ haulTypes }: { haulTypes: HaulType[] }) {
  const [period, setPeriod] = useState<PeriodValue>({ preset: 'today' })
  const sp = useSearchParams()
  const router = useSiteRouter()
  const tab = pickHaulTab(sp.get('tab'), haulTypes)
  const d = useOverview(period, tab === 'all' ? null : tab).data
  return (
    <PageBody>
      <PageHeader
        title={tr('Ringkasan')}
        description={
          d
            ? tr('Produksi, ketersediaan alat, dan fuel. {0}.', d.period.label)
            : tr('Produksi, ketersediaan alat, dan fuel dibanding target.')
        }
        actions={<PeriodRange value={period} onChange={setPeriod} days />}
      />
      {haulTypes.length === 0 ? (
        <OverviewContent period={period} haulType={null} />
      ) : (
        <Tabs
          value={tab}
          onValueChange={(t) => router.replace(`/overview?tab=${t}`, { scroll: false })}
          className="gap-6"
        >
          <TabsList
            variant="line"
            aria-label={tr('Jenis hauling')}
            className="h-10 w-full justify-start border-b border-line"
          >
            {haulTabs(haulTypes).map((t) => (
              <TabsTrigger key={t} value={t} className="flex-none px-3 text-ui">
                {t === 'all' ? tr('Semua') : HAUL_TYPE_LABEL[t]}
              </TabsTrigger>
            ))}
          </TabsList>
          {/* Radix cuma memasang tab yang aktif, jadi data tab dimuat saat dibuka saja */}
          {haulTabs(haulTypes).map((t) => (
            <TabsContent key={t} value={t} className="flex flex-col gap-6">
              <OverviewContent period={period} haulType={t === 'all' ? null : t} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </PageBody>
  )
}

/** Keterangan tab: cara menghitung, dan ritase yang belum masuk tab mana pun. */
function HaulNote({
  haulType,
  unclassified,
  plan,
}: {
  haulType: HaulType | null
  unclassified: number
  plan: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-control border border-line bg-surface-1 px-4 py-3 text-dense text-ink-2">
      <p className="flex items-start gap-2">
        <Info className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
        {haulType
          ? tr(
              'PA, UA, EWH, pareto, dan fuel dihitung per shift unit: satu shift masuk ke jenis dengan ritase terbanyak. Tanpa ritase, ikut tujuan dumping fleet-nya. Unit tanpa keduanya cuma ada di Semua.',
            )
          : tr(
              'Total diangkut menjumlahkan internal dan external. Muatan external diambil dari hasil buangan internal, jadi material yang sama bisa terhitung dua kali. Ini bukan angka produksi.',
            )}
      </p>
      {plan ? (
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
          {tr(
            'Plan dari Excel klien mencakup seluruh pekerjaan, sedangkan aktual di sini cuma ritase yang tercatat FMS. Capaian bisa terlihat rendah kalau belum semua unit terpantau.',
          )}
        </p>
      ) : null}
      {unclassified > 0 ? (
        <p className="tabular flex items-start gap-2 font-semibold text-sev-serious" role="status">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {tr(
            'Belum terklasifikasi: {0} ritase. Area dumping-nya tidak tercatat atau belum diberi jenis hauling di Site Editor.',
            fmtNumber(unclassified),
          )}
        </p>
      ) : null}
    </div>
  )
}

/** Isi Ringkasan untuk satu jenis hauling, atau seluruh site (`haulType` null). */
export function OverviewContent({ period, haulType }: { period: PeriodValue; haulType: HaulType | null }) {
  const q = useOverview(period, haulType)
  const d = q.data

  // batang dari server: tiap jam sejak awal hari produksi (jam tanpa ritase = 0), atau tiap hari untuk periode panjang
  const series = useMemo(() => {
    const mats = d?.production ?? []
    if (!d) return { labels: [] as string[], values: [] as (number | null)[][], mats, daily: false }
    const { daily, slots } = d.chart
    return {
      labels: slots.map((t) => (daily ? fmtDateShort(t) : fmtTime(t))),
      // values[material][batang]
      values: mats.map((m) => {
        const v = emptySlots(slots, d.period.to)
        for (const h of d.hourly) if (h.materialCode === m.materialCode) v[h.slot] = Math.round(h.volume)
        return v
      }),
      mats,
      daily,
    }
  }, [d])

  const waste = d ? wasteOf(d.production) : null
  const hauledTotal = d?.split === true && !haulType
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
            (haulType || m.materialCode === wasteCode) && m.targetPerHour != null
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
                      formatter: haulType ? tr('Plan {0}', m.name) : tr('Target {0}', m.name),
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
    [series, haulType],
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
        xAxis: { type: 'value', name: tr('menit') },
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

  // ritase per jam per fleet; periode panjang = rata-rata jam ke-i sejak awal hari produksi, per hari
  const ritase = useMemo(() => {
    if (!d) return { labels: [] as string[], fleets: [] as { name: string; values: (number | null)[] }[] }
    const { daily, slots, hours } = d.chart
    const days = slots.map((s) => new Date(s))
    const [from, to] = [new Date(d.period.from), new Date(d.period.to)]
    const name = (id: string) => d.fleets.find((f) => f.fleetId === id)?.fleetName ?? id
    const ids = [...new Set(d.fleetHourly.map((h) => h.fleetId))].sort()
    return {
      labels: hours.map((t) => fmtTime(t)),
      fleets: ids.map((id) => {
        const values = daily ? hours.map(() => 0) : emptySlots(hours, d.period.to)
        for (const h of d.fleetHourly)
          if (h.fleetId === id)
            values[h.slot] = daily
              ? Math.round((h.ritase / Math.max(1, daysWithHour(days, h.slot, from, to))) * 10) / 10
              : h.ritase
        return { name: name(id), values }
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
  const actions = useCorrectiveActions()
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
    <>
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : failed(q) || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Ringkasan gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {d.split ? (
            <HaulNote
              haulType={haulType}
              unclassified={d.unclassified}
              plan={haulType !== null && d.production.some((p) => p.target > 0)}
            />
          ) : null}
          {d.production.length === 0 ? (
            <EmptyState
              title={tr('Belum ada produksi di periode ini')}
              description={
                haulType
                  ? tr(
                      'Angka muncul begitu ritase {0} pertama tercatat atau plan bulanannya di-import di Pengaturan.',
                      HAUL_TYPE_LABEL[haulType],
                    )
                  : tr('Angka muncul begitu ritase pertama tercatat atau target shift diisi di Pengaturan.')
              }
            />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
              {d.production.map((p) => (
                <Hero
                  key={p.materialCode}
                  label={hauledTotal ? tr('Total diangkut {0}', p.name) : tr('Produksi {0}', p.name)}
                  actual={p.actual}
                  target={haulType && !p.target ? null : p.target}
                  plan={haulType !== null}
                  ritase={p.ritase}
                  unit={unitLabel(p.unit)}
                  bar={MATERIAL_BG[p.color]}
                />
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
            {/* SR dan rencananya berlaku untuk seluruh site */}
            {haulType ? null : (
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
            )}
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
            <Kpi
              label="Fuel consumption"
              value={fmtQty(d.fuel.totalL, 'L')}
              sub={tr('{0} unit', d.fuel.units.length)}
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
              sub={tr(
                'Rata-rata {0} jam per unit',
                fmtNumber(d.timeModel.EWH / 3600 / Math.max(1, d.unitModels.length), 1),
              )}
              good={null}
              hint={MODEL_HINT.EWH}
              onOpen={openEwh}
            />
          </div>
          <DetailDialog detail={detail} onClose={() => setDetail(null)} />
          <ActionDialog state={actionDialog} onClose={() => setActionDialog(null)} />
          {/* kiri: produksi + distribusi waktu ditumpuk supaya tingginya sejajar kolom Pareto */}
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[2fr_1fr]">
            <div className="flex flex-col gap-4">
              <section className="rounded-control border border-line bg-surface-1 p-4">
                <Chart
                  title={
                    hauledTotal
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
                    rows: series.labels.map((l, i) => [l, ...series.values.map((v) => fmtNumber(v[i]))]),
                  }}
                />
              </section>
              <section className="rounded-control border border-line bg-surface-1 p-4">
                <Chart
                  title={tr('Distribusi waktu unit per kelas alat')}
                  build={buildTime}
                  height={300}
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
              {/* baseline dan peningkatan tindakan dihitung server untuk seluruh site, jadi tidak dicatat dari tab jenis */}
              {haulType ? (
                <p className="text-label text-ink-3">
                  {tr('Tindakan perbaikan dihitung untuk seluruh site. Buka tab Semua untuk mencatatnya.')}
                </p>
              ) : (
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
              )}
              {waste && !haulType ? (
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
          {haulType ? (
            <MonthlyPlan haulType={haulType} />
          ) : (
            <ActionsSection
              filterKey={actionFilter}
              onClearFilter={() => setActionFilter(null)}
              onEdit={(action) => setActionDialog({ mode: 'edit', action })}
            />
          )}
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
                    ...ritase.fleets.map((f) => fmtNumber(f.values[i], series.daily ? 1 : 0)),
                  ]),
                }}
              />
            </section>
          </div>
        </>
      )}
    </>
  )
}

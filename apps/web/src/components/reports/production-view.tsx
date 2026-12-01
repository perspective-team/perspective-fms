'use client'

import { fmtDateShort, fmtDateTime, fmtNumber, startOfSiteDate, unitLabel } from '@fms/domain'
import type { MaterialColor } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { chartColor, materialOf, useMaterials } from '@/lib/materials'
import type { ThemeColors } from '@/lib/theme-colors'

type Unit = {
  unitId: string
  operatorName: string | null
  fleetId: string | null
  loaderUnitId: string | null
  materialCode: string
  ritase: number
  volume: number
  avgPayload: number
  avgCycleS: number | null
  avgQueueS: number | null
  workH: number
  ritPerHour: number | null
}
type Prod = {
  period: { label: string; preset: string }
  units: Unit[]
  daily: { day: string; materialCode: string; volume: number; ritase: number; target: number | null }[]
  excavators: {
    loaderUnitId: string
    volume: number
    materialCode: string
    workH: number
    perHour: number | null
  }[]
  suspects: {
    id: number
    unitId: string
    dumpEndAt: string
    suspectReason: string | null
    fleetId: string | null
    payload: number
  }[]
}
type CycleRow = {
  id: number
  dumpEndAt: string
  fleetId: string | null
  loaderUnitId: string | null
  payload: number
  payloadSource: string
  queueLoadS: number | null
  loadS: number | null
  haulS: number | null
  dumpS: number | null
  returnS: number | null
  totalS: number | null
  status: string
  suspectReason: string | null
  source: string
}

const REASON: Record<string, string> = localized(
  localized(
    localized({
      load_without_dump: 'Muat tanpa buang',
      dump_without_load: 'Buang tanpa muat',
      dwell_too_short: 'Durasi muat/buang terlalu singkat',
      cycle_too_long: 'Siklus lebih dari 120 menit',
    }),
  ),
)
const SOURCE: Record<string, string> = localized(
  localized(
    localized({
      plm: 'Payload meter',
      weighbridge: 'Timbangan',
      nominal: 'Nominal',
    }),
  ),
)
const mnt = (s: number | null | undefined) => (s == null ? '-' : fmtNumber(s / 60, 1))

export function ProductionView() {
  const [period, setPeriod] = useState<PeriodPreset>('today')
  const [unit, setUnit] = useState<string | null>(null)
  const q = useQuery({
    queryKey: ['production', period],
    queryFn: () => api<Prod>(`/api/production?period=${period}`),
  })
  const d = q.data

  const mq = useMaterials()
  const materials = mq.data?.materials ?? []
  // satu grafik per material yang punya data, urut sort material; kode tak dikenal di akhir
  const dailyMats = useMemo(() => {
    const codes = [...new Set((d?.daily ?? []).map((r) => r.materialCode))]
    return codes
      .map((code) => {
        const m = materialOf(materials, code)
        return {
          code,
          name: m?.name ?? code,
          unit: m ? unitLabel(m.unit) : '',
          color: m?.color ?? ('chart-1' as MaterialColor),
          sort: m?.sort ?? Number.POSITIVE_INFINITY,
        }
      })
      .sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code))
  }, [d, materials])
  const unitOf = (code: string) => {
    const m = materialOf(materials, code)
    return m ? unitLabel(m.unit) : ''
  }

  const buildDaily = useCallback(
    (mat: (typeof dailyMats)[number]) => (c: ThemeColors) => {
      const rows = (d?.daily ?? []).filter((r) => r.materialCode === mat.code)
      const name = mat.unit ? `${mat.name} (${mat.unit})` : mat.name
      return {
        tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${fmtNumber(v)} ${mat.unit}`.trim() },
        legend: { data: [name, 'Target'] },
        xAxis: { type: 'category', data: rows.map((r) => fmtDateShort(startOfSiteDate(r.day))) },
        yAxis: { type: 'value' },
        series: [
          {
            name,
            type: 'bar',
            data: rows.map((r) => Math.round(r.volume)),
            barMaxWidth: 18,
            itemStyle: { color: chartColor(c, mat.color) },
          },
          {
            name: 'Target',
            type: 'line',
            data: rows.map((r) => r.target),
            lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
            itemStyle: { color: c['ink-2'] },
            symbol: 'none',
          },
        ],
      }
    },
    [d],
  )

  const buildExcavator = useCallback(
    () => ({
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => tr('{0} /jam', fmtNumber(v)) },
      xAxis: { type: 'category', data: (d?.excavators ?? []).map((e) => e.loaderUnitId) },
      yAxis: { type: 'value', name: tr('per jam') },
      series: [
        {
          name: tr('Produktivitas'),
          type: 'bar',
          data: (d?.excavators ?? []).map((e) => Math.round(e.perHour ?? 0)),
          barMaxWidth: 36,
        },
      ],
    }),
    [d],
  )

  return (
    <PageBody>
      <PageHeader
        title={tr('Produksi & Ritase')}
        description={tr(
          'Ritase dihitung otomatis dari geofence muat dan buang, tanpa checker. Klik angka ritase untuk melihat ritase individunya.',
        )}
        actions={<PeriodFilter value={period} onChange={setPeriod} />}
      />
      {q.isPending || mq.isPending ? (
        <LoadingRows rows={10} />
      ) : q.isError || mq.isError || !d ? (
        <ErrorState
          message={q.error?.message ?? mq.error?.message ?? tr('Data produksi gagal dimuat')}
          onRetry={() => {
            void q.refetch()
            void mq.refetch()
          }}
        />
      ) : (
        <>
          {dailyMats.length === 0 ? (
            <EmptyState
              title={tr('Belum ada produksi 30 hari terakhir')}
              description={tr('Grafik harian muncul begitu ada ritase yang tercatat.')}
            />
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {dailyMats.map((m) => (
                <section key={m.code} className="rounded-control border border-line bg-surface-1 p-4">
                  <Chart
                    title={tr('{0} harian 30 hari vs target', m.name)}
                    build={buildDaily(m)}
                    table={{
                      columns: [tr('Tanggal'), 'Volume', 'Target'],
                      rows: d.daily
                        .filter((r) => r.materialCode === m.code)
                        .map((r) => [r.day, fmtNumber(r.volume), fmtNumber(r.target)]),
                    }}
                  />
                </section>
              ))}
            </div>
          )}

          <section className="rounded-control border border-line bg-surface-1">
            <header className="flex items-baseline justify-between border-b border-line px-4 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Ritase per unit')}</h2>
              <span className="text-label text-ink-2">{d.period.label}</span>
            </header>
            {d.units.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={tr('Belum ada ritase di periode ini')}
                  description={tr('Ritase akan muncul begitu truk selesai buang dan keluar area disposal.')}
                />
              </div>
            ) : (
              <div className="max-h-[520px] overflow-auto">
                <table className="w-full text-dense">
                  <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2 text-left font-medium">Unit</th>
                      <th className="px-4 py-2 text-left font-medium">Operator</th>
                      <th className="px-4 py-2 text-left font-medium">Excavator</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Ritase')}</th>
                      <th className="px-4 py-2 text-right font-medium">Volume</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Payload rata-rata')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('CT rata-rata (mnt)')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Antri (mnt)')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Rit/jam')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {d.units.map((u) => (
                      <tr key={u.unitId} className="hover:bg-surface-2">
                        <td className="px-4 py-2 font-semibold text-ink">{u.unitId}</td>
                        <td className="px-4 py-2 text-ink-2">{u.operatorName ?? '-'}</td>
                        <td className="px-4 py-2 text-ink-2">{u.loaderUnitId ?? '-'}</td>
                        <td className="tabular px-4 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setUnit(u.unitId)}
                            className="font-semibold text-accent-text underline-offset-4 hover:underline"
                          >
                            {fmtNumber(u.ritase)}
                          </button>
                        </td>
                        <td className="tabular px-4 py-2 text-right text-ink">
                          {fmtNumber(u.volume)} <span className="text-ink-3">{unitOf(u.materialCode)}</span>
                        </td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">
                          {fmtNumber(u.avgPayload, 1)}
                        </td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">{mnt(u.avgCycleS)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">{mnt(u.avgQueueS)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">
                          {fmtNumber(u.ritPerHour, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <Chart
                title={tr('Produktivitas excavator')}
                build={buildExcavator}
                table={{
                  columns: ['Excavator', 'Volume', tr('Jam kerja'), tr('Per jam')],
                  rows: d.excavators.map((e) => [
                    e.loaderUnitId,
                    fmtNumber(e.volume),
                    fmtNumber(e.workH, 1),
                    fmtNumber(e.perHour),
                  ]),
                }}
              />
            </section>
            <section className="rounded-control border border-line bg-surface-1">
              <header className="border-b border-line px-4 py-3">
                <h2 className="text-section font-semibold text-ink">{tr('Ritase perlu dicek')}</h2>
                <p className="text-label text-ink-2">
                  {tr('Tidak masuk total produksi sampai dicek pengawas.')}
                </p>
              </header>
              {d.suspects.length === 0 ? (
                <p className="px-4 py-3 text-dense text-ink-2">
                  {tr('Tidak ada ritase janggal di periode ini.')}
                </p>
              ) : (
                <ul className="max-h-[300px] divide-y divide-line-subtle overflow-auto">
                  {d.suspects.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2 text-dense">
                      <span className="font-semibold text-ink">{s.unitId}</span>
                      <span className="flex-1 text-ink-2">
                        {REASON[s.suspectReason ?? ''] ?? s.suspectReason}
                      </span>
                      <span className="tabular text-ink-3">{fmtDateTime(s.dumpEndAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
      <UnitCycles unitId={unit} period={period} onClose={() => setUnit(null)} />
    </PageBody>
  )
}

function UnitCycles({
  unitId,
  period,
  onClose,
}: {
  unitId: string | null
  period: PeriodPreset
  onClose: () => void
}) {
  const q = useQuery({
    queryKey: ['unit-cycles', unitId, period],
    queryFn: () => api<CycleRow[]>(`/api/production/cycles?unit=${unitId}&period=${period}`),
    enabled: !!unitId,
  })
  return (
    <Sheet open={!!unitId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 border-line p-0 sm:max-w-[760px]">
        <SheetHeader className="border-b border-line p-5">
          <SheetTitle className="text-title text-ink">{tr('Ritase {0}', unitId)}</SheetTitle>
          <SheetDescription className="text-ink-2">
            {tr('Setiap baris = satu ritase dari geofence muat sampai keluar area disposal.')}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto">
          {q.isPending ? (
            <div className="p-5">
              <LoadingRows rows={8} />
            </div>
          ) : q.isError ? (
            <div className="p-5">
              <ErrorState message={q.error.message} />
            </div>
          ) : (
            <table className="w-full text-dense">
              <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 text-left font-medium">{tr('Selesai buang')}</th>
                  <th className="px-3 py-2 text-left font-medium">Excavator</th>
                  <th className="px-3 py-2 text-right font-medium">Payload</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Antri')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Loading')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Travel load')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Dumping')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Travel empty')}</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {q.data.map((c) => (
                  <tr key={c.id} className={c.status === 'suspect' ? 'bg-st-delay/10' : ''}>
                    <td className="tabular px-3 py-1.5 text-ink">{fmtDateTime(c.dumpEndAt)}</td>
                    <td className="px-3 py-1.5 text-ink-2">{c.loaderUnitId ?? '-'}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink" title={SOURCE[c.payloadSource]}>
                      {fmtNumber(c.payload, 1)}
                    </td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{mnt(c.queueLoadS)}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{mnt(c.loadS)}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{mnt(c.haulS)}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{mnt(c.dumpS)}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{mnt(c.returnS)}</td>
                    <td className="tabular px-3 py-1.5 text-right font-medium text-ink">{mnt(c.totalS)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

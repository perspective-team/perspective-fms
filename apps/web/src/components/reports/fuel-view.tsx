'use client'

import { fmtDateTime, fmtNumber, fmtQty, fmtTime, fuelRatioUnit, unitLabel } from '@fms/domain'
import type { MaterialUnit } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Droplets } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { SearchSelect } from '@/components/ui/search-select'
import { api } from '@/lib/api'
import { HAUL_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { type PeriodValue, periodKey } from '@/lib/period-range'
import { failed } from '@/lib/query-client'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import {
  type HaulGroupReport,
  HaulTabs,
  type HaulView,
  MissingPlan,
  PlanVsActualCharts,
  TON_KM,
  useHaulAvailable,
} from './haul-section'

type FuelData = {
  period: { label: string }
  threshold: number
  /** null = site tanpa kelompok hauling */
  haul: { view: HaulView; groups: HaulGroupReport[] } | null
  units: {
    unitId: string
    cls: string
    modelId: string
    inL: number
    outL: number
    usedL: number
    engineH: number
    idleH: number
    idleFuelL: number
    standardLph: number | null
    rateLph: number | null
    deviationPct: number | null
  }[]
  fleets: {
    fleetId: string
    materialCode: string
    materialName: string
    materialUnit: MaterialUnit
    volume: number
    liter: number
    /** ton km, cuma di site dengan kelompok hauling (fuel ratio L/ton km) */
    tonKm: number | null
    ratio: number | null
    target: number | null
  }[]
  refuels: {
    id: number
    unitId: string
    ts: string
    liters: number
    consumedSincePrevL: number | null
    deviationPct: number | null
    source: string
    fuelman: string | null
    flagged: boolean
  }[]
}

export function FuelView() {
  const [period, setPeriod] = useState<PeriodValue>({ preset: 'today' })
  const [unit, setUnit] = useState<string | null>(null)
  const [view, setView] = useState<HaulView>('internal')
  const key = periodKey(period)
  const q = useQuery({
    queryKey: ['fuel', key, view],
    queryFn: () => api<FuelData>(`/api/fuel?${key}&haul=${view}`),
  })
  const d = q.data
  const hasHaul = useHaulAvailable(d && d.haul !== null)
  // unit terpilih tidak ada di tab ini: pindah ke unit pertama tab itu
  const selected = (d?.units.some((u) => u.unitId === unit) ? unit : d?.units[0]?.unitId) ?? null
  // grafik per jam cuma masuk akal sampai satu hari produksi; rentang lebih panjang tetap menampilkan hari ini
  const hourlyLong =
    period.preset === 'custom' && period.to.getTime() - period.from.getTime() > 26 * 3_600_000
  const hourlyKey = hourlyLong ? periodKey({ preset: 'today' }) : key
  const hourly = useQuery({
    queryKey: ['fuel-hourly', selected, hourlyKey],
    queryFn: () =>
      api<{ hour: string; usedL: number; rateLph: number | null; idleFuelL: number }[]>(
        `/api/fuel/units/${selected}/hourly?${hourlyKey}`,
      ),
    enabled: !!selected,
  })
  const std = d?.units.find((u) => u.unitId === selected)?.standardLph ?? null

  const buildRate = useCallback(
    (c: ThemeColors) => ({
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => tr('{0} L/jam', fmtNumber(v, 1)) },
      xAxis: { type: 'category', data: (hourly.data ?? []).map((h) => fmtTime(h.hour)) },
      yAxis: { type: 'value', name: tr('L/jam') },
      series: [
        {
          name: 'Fuel rate',
          type: 'line',
          data: (hourly.data ?? []).map((h) => (h.rateLph != null ? Math.round(h.rateLph * 10) / 10 : null)),
          areaStyle: { opacity: 0.08 },
          markLine: std
            ? {
                symbol: 'none',
                lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
                label: { formatter: tr('Standar'), color: c['ink-2'], position: 'insideEndTop' },
                data: [{ yAxis: std }],
              }
            : undefined,
        },
      ],
    }),
    [hourly.data, std],
  )

  const ranking = [...(d?.units ?? [])]
    .filter((u) => u.deviationPct != null && u.engineH > 0.5)
    .sort((a, b) => (b.deviationPct ?? 0) - (a.deviationPct ?? 0))
    .slice(0, 8)

  return (
    <PageBody>
      <PageHeader
        title={tr('Fuel')}
        description={tr(
          'Data dari flow meter di jalur masuk & balik mesin, tanpa melubangi tangki. Fuel terpakai = aliran masuk dikurangi aliran balik.',
        )}
        actions={<PeriodRange value={period} onChange={setPeriod} />}
      />
      {hasHaul ? <HaulTabs value={view} onChange={setView} /> : null}
      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : failed(q) || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Data fuel gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {d.fleets.length === 0 ? (
            <EmptyState
              icon={Droplets}
              title={tr('Belum ada fuel ratio fleet di periode ini')}
              description={tr('Fuel ratio muncul begitu fleet punya ritase dan data fuel.')}
            />
          ) : null}
          {d.haul ? (
            <>
              <MissingPlan groups={d.haul.groups} />
              <PlanVsActualCharts groups={d.haul.groups} production={false} />
            </>
          ) : null}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <h2 className="text-dense text-ink-2">Fuel consumption</h2>
              <p className="truncate text-label text-ink-3">
                {d.haul && d.haul.view !== 'all' ? HAUL_LABEL[d.haul.view] : tr('Semua unit')}
              </p>
              <p className="stretch-condensed tabular text-kpi font-semibold text-ink">
                {fmtQty(
                  d.units.reduce((a, u) => a + u.usedL, 0),
                  'L',
                )}
              </p>
              <p className="tabular text-label text-ink-3">
                {tr(
                  '{0} unit, rincian di tabel per unit',
                  d.haul ? d.units.filter((u) => u.usedL > 0).length : d.units.length,
                )}
              </p>
            </section>
            {d.fleets.map((f) => {
              const tkm = f.tonKm != null
              const ratioUnit = tkm ? TON_KM : fuelRatioUnit(f.materialUnit)
              const bad = f.ratio != null && f.target != null && f.ratio > f.target * 1.05
              return (
                <section key={f.fleetId} className="rounded-control border border-line bg-surface-1 p-4">
                  <h2 className="text-dense text-ink-2">Fuel ratio {f.fleetId}</h2>
                  <p className="truncate text-label text-ink-3">{f.materialName}</p>
                  <p className="stretch-condensed tabular text-kpi font-semibold text-ink">
                    {fmtNumber(f.ratio, tkm ? 3 : 2)}
                  </p>
                  <p
                    className={cn(
                      'text-label',
                      f.target == null ? 'text-ink-3' : bad ? 'text-sev-serious' : 'text-st-operating',
                    )}
                  >
                    {f.target != null
                      ? tkm
                        ? tr('{0}, plan {1}', ratioUnit, fmtNumber(f.target, 3))
                        : tr('{0}, target {1}', ratioUnit, fmtNumber(f.target, 2))
                      : tr('{0}, belum ada target', ratioUnit)}
                  </p>
                  <p className="tabular text-label text-ink-3">
                    {tr(
                      '{0} L untuk {1} {2}',
                      fmtNumber(f.liter),
                      fmtNumber(f.tonKm ?? f.volume),
                      tkm ? 'ton km' : unitLabel(f.materialUnit),
                    )}
                  </p>
                </section>
              )
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section className="rounded-control border border-line bg-surface-1 p-4">
              <div className="mb-2 flex items-center gap-2">
                <div className="flex items-center gap-2 text-dense text-ink-2">
                  Unit
                  <SearchSelect
                    aria-label="Unit"
                    value={selected ?? ''}
                    onChange={setUnit}
                    className="h-8 w-auto min-w-28 text-dense"
                    options={d.units.map((u) => ({ value: u.unitId, label: u.unitId }))}
                  />
                </div>
              </div>
              <Chart
                title={
                  hourlyLong
                    ? tr('Fuel rate per jam {0}, hari ini', selected ?? '')
                    : tr('Fuel rate per jam {0}', selected ?? '')
                }
                build={buildRate}
                table={{
                  columns: [tr('Jam'), tr('Terpakai (L)'), tr('L/jam'), tr('Fuel idle (L)')],
                  rows: (hourly.data ?? []).map((h) => [
                    fmtTime(h.hour),
                    fmtNumber(h.usedL, 1),
                    fmtNumber(h.rateLph, 1),
                    fmtNumber(h.idleFuelL, 1),
                  ]),
                }}
              />
            </section>
            <section className="rounded-control border border-line bg-surface-1">
              <header className="border-b border-line px-4 py-3">
                <h2 className="text-section font-semibold text-ink">{tr('Paling boros vs standar')}</h2>
              </header>
              <ol className="divide-y divide-line-subtle">
                {ranking.map((u, i) => (
                  <li key={u.unitId} className="flex items-center gap-3 px-4 py-2 text-dense">
                    <span className="tabular w-5 text-ink-3">{i + 1}</span>
                    <button
                      type="button"
                      onClick={() => setUnit(u.unitId)}
                      className="font-semibold text-ink hover:underline"
                    >
                      {u.unitId}
                    </button>
                    <span className="tabular flex-1 text-right text-ink-2">
                      {tr('{0} L/jam', fmtNumber(u.rateLph, 1))}
                    </span>
                    <span
                      className={cn(
                        'tabular w-16 text-right font-medium',
                        (u.deviationPct ?? 0) > 15 ? 'text-sev-serious' : 'text-ink-2',
                      )}
                    >
                      {(u.deviationPct ?? 0) > 0 ? '+' : ''}
                      {fmtNumber(u.deviationPct, 0)}%
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section className="rounded-control border border-line bg-surface-1">
            <header className="flex items-baseline justify-between border-b border-line px-4 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Cek isi fuel vs pemakaian')}</h2>
              <span className="text-label text-ink-2">
                {tr('Merah: selisih isi vs terbakar lebih dari {0}%', d.threshold)}
              </span>
            </header>
            {d.refuels.length === 0 ? (
              <p className="flex items-center gap-2 px-4 py-3 text-dense text-ink-2">
                <Droplets className="size-4" aria-hidden /> {tr('Belum ada isi ulang di periode ini.')}
              </p>
            ) : (
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full text-dense">
                  <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2 text-left font-medium">{tr('Waktu')}</th>
                      <th className="px-4 py-2 text-left font-medium">Unit</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Isi (L)')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Terpakai flow meter (L)')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Selisih')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {d.refuels.map((r) => (
                      <tr key={r.id} className={cn(r.flagged && 'bg-st-breakdown/10')}>
                        <td className="tabular px-4 py-2 text-ink-2">{fmtDateTime(r.ts)}</td>
                        <td className="px-4 py-2 font-semibold text-ink">{r.unitId}</td>
                        <td className="tabular px-4 py-2 text-right text-ink">{fmtNumber(r.liters, 1)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">
                          {fmtNumber(r.consumedSincePrevL, 1)}
                        </td>
                        <td
                          className={cn(
                            'tabular px-4 py-2 text-right font-medium',
                            r.flagged ? 'text-st-breakdown' : 'text-ink-2',
                          )}
                        >
                          {r.deviationPct == null ? '-' : `${fmtNumber(r.deviationPct, 1)}%`}
                          {r.flagged ? tr(' Perlu dicek') : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-control border border-line bg-surface-1">
            <header className="border-b border-line px-4 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Fuel consumption per unit')}</h2>
              {d.haul && d.haul.view !== 'all' ? (
                <p className="text-label text-ink-2">
                  {tr(
                    'Truk yang mengangkut internal dan eksternal: liter dan jamnya dibagi menurut jarak angkut.',
                  )}
                </p>
              ) : null}
            </header>
            <div className="max-h-[480px] overflow-auto">
              <table className="w-full text-dense">
                <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 text-left font-medium">Unit</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Fuel masuk (L)')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Fuel balik ke tangki (L)')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Terpakai (L)')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('HM')}</th>
                    <th className="px-4 py-2 text-right font-medium">Fuel rate</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Standar')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Fuel idle (L)')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.units.map((u) => (
                    <tr key={u.unitId} className="hover:bg-surface-2">
                      <td className="px-4 py-2 font-semibold text-ink">{u.unitId}</td>
                      <td className="tabular px-4 py-2 text-right text-ink-2">{fmtNumber(u.inL)}</td>
                      <td className="tabular px-4 py-2 text-right text-ink-2">{fmtNumber(u.outL)}</td>
                      <td className="tabular px-4 py-2 text-right text-ink">{fmtNumber(u.usedL)}</td>
                      <td className="tabular px-4 py-2 text-right text-ink-2">{fmtNumber(u.engineH, 1)}</td>
                      <td className="tabular px-4 py-2 text-right text-ink">{fmtNumber(u.rateLph, 1)}</td>
                      <td className="tabular px-4 py-2 text-right text-ink-3">
                        {fmtNumber(u.standardLph, 0)}
                      </td>
                      <td className="tabular px-4 py-2 text-right text-ink-2">{fmtNumber(u.idleFuelL, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </PageBody>
  )
}

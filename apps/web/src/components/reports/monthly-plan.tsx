'use client'

import {
  currentShiftSchedule,
  fmtMonthYear,
  fmtNumber,
  fmtPct,
  shiftAtIn,
  startOfSiteDate,
} from '@fms/domain'
import type { HaulGroup } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { CalendarRange } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { SearchSelect } from '@/components/ui/search-select'
import { api } from '@/lib/api'
import { HAUL_LABEL, type HaulPlanDto } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { failed } from '@/lib/query-client'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import { ratioOf } from './haul-section'

type Month = { month: string; plan: number | null; actual: number | null }

const label = (month: string) => fmtMonthYear(startOfSiteDate(`${month}-01`))
/** `+1.250` / `-1.250`: tandanya selalu tampil, jadi arti selisih tidak cuma dari warna. */
const signed = (n: number | null) => (n !== null && n > 0 ? `+${fmtNumber(n)}` : fmtNumber(n))

/**
 * Plan vs aktual 12 bulan per kelompok, tidak ikut filter periode. Plan dan aktual dua-duanya dari Excel klien;
 * tonase hitungan FMS sengaja tidak dicampur di sini (keputusan Abel 26 Des).
 */
export function MonthlyPlan({ groups }: { groups: HaulGroup[] }) {
  // tahun hari produksi berjalan: 1 Januari jam 03.00 masih tahun lalu
  const [thisYear] = useState(() => shiftAtIn(currentShiftSchedule(), siteNow()).shiftDate.slice(0, 4))
  const [picked, setPicked] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['haul-plans'], queryFn: () => api<HaulPlanDto[]>('/api/haul-plans') })
  const planYears = q.data?.filter((p) => groups.includes(p.group)).map((p) => p.month.slice(0, 4)) ?? []
  const years = [...new Set([thisYear, ...planYears])].sort().reverse()
  const year = picked && years.includes(picked) ? picked : thisYear

  return (
    <section
      className="rounded-control border border-line bg-surface-1"
      aria-label={tr('Plan vs aktual 12 bulan')}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-col">
          <h2 className="text-section font-semibold text-ink">{tr('Plan vs aktual 12 bulan')}</h2>
          <p className="text-label text-ink-2">{tr('Aktual dari Excel klien, bukan hitungan ritase FMS.')}</p>
        </div>
        {years.length > 1 ? (
          <SearchSelect
            aria-label={tr('Tahun plan')}
            className="h-8 w-28"
            value={year}
            options={years.map((y) => ({ value: y, label: y }))}
            onChange={setPicked}
          />
        ) : null}
      </header>
      <div className="p-4">
        {q.isPending ? (
          <LoadingRows rows={6} />
        ) : failed(q) || !q.data ? (
          <ErrorState
            message={q.error?.message ?? tr('Plan bulanan gagal dimuat')}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <div className={cn('grid grid-cols-1 gap-6', groups.length > 1 && 'xl:grid-cols-2')}>
            {groups.map((g) => (
              <GroupYear key={g} group={g} year={year} plans={q.data} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function GroupYear({ group, year, plans }: { group: HaulGroup; year: string; plans: HaulPlanDto[] }) {
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i): Month => {
        const month = `${year}-${String(i + 1).padStart(2, '0')}`
        const p = plans.find((x) => x.group === group && x.month === month)
        return { month, plan: p?.productionTon ?? null, actual: p?.reportedTon ?? null }
      }),
    [group, year, plans],
  )
  const build = useCallback(
    (c: ThemeColors) => ({
      tooltip: {
        trigger: 'axis',
        valueFormatter: (v: number | null) => (v == null ? '-' : `${fmtNumber(v)} ton`),
      },
      legend: { data: [tr('Aktual'), 'Plan'] },
      xAxis: { type: 'category', data: months.map((m) => label(m.month)) },
      yAxis: { type: 'value', name: 'ton' },
      series: [
        {
          name: tr('Aktual'),
          type: 'bar',
          data: months.map((m) => m.actual),
          barMaxWidth: 28,
          itemStyle: { color: c['chart-1'] },
        },
        {
          name: 'Plan',
          type: 'line',
          data: months.map((m) => m.plan),
          lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
          itemStyle: { color: c['ink-2'] },
          // titik tetap tampil: bulan yang berdiri sendiri tidak punya garis
          symbol: 'circle',
          symbolSize: 6,
        },
      ],
    }),
    [months],
  )
  if (months.every((m) => m.plan === null))
    return (
      <EmptyState
        icon={CalendarRange}
        title={tr('Belum ada plan {0} untuk {1}', HAUL_LABEL[group], year)}
        description={tr('Plan diisi lewat import Excel di Pengaturan, tab Plan bulanan.')}
      />
    )
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Chart title={`${HAUL_LABEL[group]}, ${year}`} build={build} />
      <div className="overflow-x-auto rounded-control border border-line">
        <table className="w-full text-dense">
          <thead className="text-label text-ink-2">
            <tr className="border-b border-line">
              <th className="px-3 py-2 text-left font-medium">{tr('Bulan')}</th>
              <th className="px-3 py-2 text-right font-medium">{tr('Plan (ton)')}</th>
              <th className="px-3 py-2 text-right font-medium">{tr('Aktual (ton)')}</th>
              <th className="px-3 py-2 text-right font-medium">{tr('Capaian')}</th>
              <th className="px-3 py-2 text-right font-medium">{tr('Selisih (ton)')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {months.map((m) => {
              const diff = m.plan === null || m.actual === null ? null : m.actual - m.plan
              return (
                <tr key={m.month} className="hover:bg-surface-2">
                  <td className="px-3 py-2 whitespace-nowrap text-ink">{label(m.month)}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-2">{fmtNumber(m.plan)}</td>
                  <td className="tabular px-3 py-2 text-right text-ink">{fmtNumber(m.actual)}</td>
                  <td className="tabular px-3 py-2 text-right text-ink">
                    {fmtPct(ratioOf(m.actual, m.plan), 1)}
                  </td>
                  <td
                    className={cn(
                      'tabular px-3 py-2 text-right',
                      diff === null ? 'text-ink-2' : diff >= 0 ? 'text-st-operating' : 'text-st-breakdown',
                    )}
                  >
                    {signed(diff)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

'use client'

import { fmtNumber, fmtPct, haulAchievement } from '@fms/domain'
import type { HaulType } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { CalendarRange, FileSpreadsheet, FileText } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { api } from '@/lib/api'
import { HAUL_TYPE_LABEL, type HaulPlanYear, monthLabel } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { useSitePath } from '@/lib/site-router'
import type { ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import { HaulPlanImportButton } from './haul-plan-import'

/** `+1.250` / `-1.250`: tandanya selalu tampil, jadi arti selisih tidak cuma dari warna. */
const signed = (n: number | null) => (n !== null && n > 0 ? `+${fmtNumber(n)}` : fmtNumber(n))

/**
 * Plan vs aktual 12 bulan satu jenis hauling. Plan dan aktual dua-duanya dari Excel klien; tonase hitungan FMS
 * sengaja tidak dicampur di sini (keputusan Abel 26 Des).
 */
export function MonthlyPlan({ haulType }: { haulType: HaulType }) {
  const path = useSitePath()
  const [year, setYear] = useState<number | null>(null)
  const params = `type=${haulType}${year ? `&year=${year}` : ''}`
  const q = useQuery({
    queryKey: ['haul-plan', haulType, year],
    queryFn: () => api<HaulPlanYear>(`/api/haul-plan?${params}`),
  })
  const d = q.data
  const hasPlan = d?.months.some((m) => m.planTon !== null) ?? false

  const build = useCallback(
    (c: ThemeColors) => {
      const months = d?.months ?? []
      const actual = tr('Aktual dari Excel klien')
      return {
        tooltip: {
          trigger: 'axis',
          valueFormatter: (v: number | null) => (v == null ? '-' : `${fmtNumber(v)} ton`),
        },
        legend: { data: [actual, 'Plan'] },
        xAxis: { type: 'category', data: months.map((m) => monthLabel(m.month)) },
        yAxis: { type: 'value', name: 'ton' },
        series: [
          {
            name: actual,
            type: 'bar',
            data: months.map((m) => m.reportedTon),
            barMaxWidth: 28,
            itemStyle: { color: c['chart-1'] },
          },
          {
            name: 'Plan',
            type: 'line',
            data: months.map((m) => m.planTon),
            lineStyle: { color: c['ink-2'], type: 'dashed', width: 1.5 },
            itemStyle: { color: c['ink-2'] },
            // titik tetap tampil: bulan yang berdiri sendiri tidak punya garis
            symbol: 'circle',
            symbolSize: 6,
          },
        ],
      }
    },
    [d],
  )

  return (
    <section
      className="rounded-control border border-line bg-surface-1"
      aria-label={tr('Plan bulanan {0}', HAUL_TYPE_LABEL[haulType])}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-col">
          <h2 className="text-section font-semibold text-ink">
            {tr('Plan bulanan {0}', HAUL_TYPE_LABEL[haulType])}
          </h2>
          <p className="text-label text-ink-2">{tr('Aktual dari Excel klien, bukan hitungan ritase FMS.')}</p>
        </div>
        {d ? (
          <div className="flex flex-wrap items-center gap-2">
            {d.years.length > 1 ? (
              <SearchSelect
                aria-label={tr('Tahun plan')}
                className="h-8 w-24"
                value={String(d.year)}
                options={d.years.map((y) => ({ value: String(y), label: String(y) }))}
                onChange={(v) => setYear(Number(v))}
              />
            ) : null}
            {hasPlan ? (
              <>
                <Button asChild variant="outline" size="sm">
                  <a
                    href={path(`/api/haul-plan/export?type=${haulType}&year=${d.year}&format=xlsx`)}
                    download
                  >
                    <FileSpreadsheet /> Export Excel
                  </a>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <a href={path(`/api/haul-plan/export?type=${haulType}&year=${d.year}&format=csv`)} download>
                    <FileText /> Export CSV
                  </a>
                </Button>
              </>
            ) : null}
            {hasPlan && d.canImport ? <HaulPlanImportButton haulType={haulType} /> : null}
          </div>
        ) : null}
      </header>
      <div className="flex flex-col gap-4 p-4">
        {q.isPending ? (
          <LoadingRows rows={6} />
        ) : failed(q) || !d ? (
          <ErrorState
            message={q.error?.message ?? tr('Plan bulanan gagal dimuat')}
            onRetry={() => void q.refetch()}
          />
        ) : !hasPlan ? (
          <EmptyState
            icon={CalendarRange}
            title={tr('Belum ada plan {0} untuk {1}', HAUL_TYPE_LABEL[haulType], d.year)}
            description={
              d.canImport
                ? tr('Import Excel plan dari klien untuk melihat plan dan aktual per bulan.')
                : tr('Minta admin mengimport Excel plan dari klien.')
            }
            action={d.canImport ? <HaulPlanImportButton haulType={haulType} /> : undefined}
          />
        ) : (
          <>
            <Chart title={tr('Plan vs aktual per bulan, {0}', d.year)} build={build} />
            <div className="overflow-x-auto rounded-control border border-line">
              <table className="w-full text-dense">
                <thead className="text-label text-ink-2">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 text-left font-medium">{tr('Bulan')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Plan (ton)')}</th>
                    <th className="px-4 py-2 text-right font-medium">
                      {tr('Aktual dari Excel klien (ton)')}
                    </th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Capaian')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Selisih (ton)')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.months.map((m) => {
                    const a = haulAchievement(m.planTon, m.reportedTon)
                    return (
                      <tr key={m.month} className="hover:bg-surface-2">
                        <td className="px-4 py-2 text-ink">{monthLabel(m.month)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">{fmtNumber(m.planTon)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink">{fmtNumber(m.reportedTon)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink">{fmtPct(a.pct, 1)}</td>
                        <td
                          className={cn(
                            'tabular px-4 py-2 text-right',
                            a.diff === null
                              ? 'text-ink-2'
                              : a.diff >= 0
                                ? 'text-st-operating'
                                : 'text-st-breakdown',
                          )}
                        >
                          {signed(a.diff)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

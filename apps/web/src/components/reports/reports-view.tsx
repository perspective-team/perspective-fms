'use client'

import { fmtDateTime, fmtNumber, fmtPct } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { PerspectiveMark } from '@/components/brand/logo'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SCREEN_ROWS } from '@/components/ui/show-all'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type Sheet = {
  name: string
  note?: string
  columns: { header: string; key: string; numFmt?: string; planKey?: string }[]
  rows: Record<string, unknown>[]
}

/** Actual vs plan di baris yang sama (sama dengan warna di Excel): true capai, false di bawah. */
function meetsPlan(r: Record<string, unknown>, c: Sheet['columns'][number]): boolean | null {
  const v = r[c.key]
  const plan = c.planKey ? r[c.planKey] : null
  return typeof v === 'number' && typeof plan === 'number' && plan > 0 ? v >= plan : null
}
type Report = { title: string; periodLabel: string; sheets: Sheet[] }

/** Baris yang tampil di layar per tabel sebelum "Tampilkan semua". Cetak/PDF dan Excel tetap semua baris. */

const TYPES = localized(
  localized(
    localized([
      { key: 'production', label: 'Produksi harian' },
      { key: 'ritase', label: 'Ritase per unit' },
      { key: 'fuel', label: 'Fuel & fuel ratio' },
      { key: 'overspeed', label: 'Overspeed' },
      { key: 'availability', label: 'Breakdown & ketersediaan' },
      { key: 'timemodel', label: 'Jam kerja unit' },
      { key: 'p2h', label: 'P2H & kesiapan kerja' },
    ] as const),
  ),
)

function cell(v: unknown, fmt?: string): string {
  if (v == null || v === '') return '-'
  if (typeof v === 'number') {
    if (fmt === '0.0%') return fmtPct(v, 1)
    if (fmt === '#,##0.00') return fmtNumber(v, 2)
    if (fmt === '#,##0.0') return fmtNumber(v, 1)
    if (fmt === '#,##0') return fmtNumber(v)
    return String(v)
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(v)
  return String(v)
}

export function ReportsView({ siteName }: { siteName: string }) {
  const [type, setType] = useState<(typeof TYPES)[number]['key']>('production')
  const [period, setPeriod] = useState<PeriodPreset>('today')
  // kunci type:period:sheet, jadi ganti laporan/periode otomatis kembali ke 50 baris
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const q = useQuery({
    queryKey: ['report', type, period],
    queryFn: () => api<Report>(`/api/reports/${type}?period=${period}`),
  })

  return (
    <PageBody className="print:p-0">
      <div className="print:hidden">
        <PageHeader
          title={tr('Laporan')}
          description={tr(
            'Pilih jenis laporan dan periode. Angka sama dengan halaman Ringkasan untuk periode yang sama.',
          )}
          actions={
            <>
              <Button variant="secondary" onClick={() => window.print()} disabled={!q.data}>
                <Printer /> {tr('Cetak / Simpan PDF')}
              </Button>
              <Button asChild>
                <a href={`/api/reports/${type}?period=${period}&format=xlsx`} download>
                  <FileSpreadsheet /> Export Excel
                </a>
              </Button>
              <Button asChild variant="secondary">
                <a href={`/api/reports/${type}?period=${period}&format=csv`} download>
                  <FileText /> Export CSV
                </a>
              </Button>
            </>
          }
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">{tr('Jenis laporan')}</legend>
          {TYPES.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={type === t.key}
              onClick={() => setType(t.key)}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                type === t.key
                  ? 'border-accent-line/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {t.label}
            </button>
          ))}
        </fieldset>
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>

      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <article className="flex flex-col gap-6 font-medium">
          {/* kop laporan (tampil di cetak) */}
          <header className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-3">
              <PerspectiveMark className="size-7 text-accent-text print:text-ink" />
              <div className="flex flex-col">
                <span className="stretch-wide text-section font-bold text-ink">Perspective</span>
                <span className="text-label text-ink-2">{siteName}</span>
              </div>
            </div>
            <div className="flex flex-col items-end">
              <h2 className="text-title font-bold text-ink">{q.data.title}</h2>
              <span className="text-dense text-ink-2">{tr('Periode {0}', q.data.periodLabel)}</span>
            </div>
          </header>
          {q.data.sheets.map((s) => {
            const expKey = `${type}:${period}:${s.name}`
            const all = expanded[expKey] === true
            return (
              // tabel panjang boleh terpotong antar halaman (dulu seluruh bagian didorong ke halaman 2, halaman 1 kosong);
              // judul tetap menempel ke tabel, satu baris tidak terbelah
              <section key={s.name}>
                <h3 className="mb-2 text-section font-bold text-ink break-after-avoid">{s.name}</h3>
                {s.note ? <p className="-mt-1 mb-2 text-label text-ink-2">{s.note}</p> : null}
                {s.rows.length === 0 ? (
                  <EmptyState
                    title={tr('Tidak ada data')}
                    description={tr('Belum ada data untuk bagian ini di periode terpilih.')}
                  />
                ) : (
                  <div className="overflow-auto rounded-control border border-line print:overflow-visible">
                    <table className="w-full text-dense">
                      <thead className="bg-surface-1 text-label text-ink">
                        <tr className="border-b border-line">
                          {s.columns.map((c) => (
                            <th
                              key={c.key}
                              className={cn(
                                'px-3 py-2 font-semibold',
                                c.numFmt && c.numFmt !== 'dd mmm yyyy hh:mm' ? 'text-right' : 'text-left',
                              )}
                            >
                              {c.header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {s.rows.map((r, i) => (
                          <tr
                            // biome-ignore lint/suspicious/noArrayIndexKey: baris laporan statis
                            key={i}
                            // baris lebih dari 50 disembunyikan di layar saja, tetap ikut tercetak
                            className={cn(
                              'break-inside-avoid',
                              !all && i >= SCREEN_ROWS && 'hidden print:table-row',
                            )}
                          >
                            {s.columns.map((c) => {
                              const ok = meetsPlan(r, c)
                              return (
                                <td
                                  key={c.key}
                                  title={
                                    ok === null ? undefined : ok ? tr('Capai plan') : tr('Di bawah plan')
                                  }
                                  className={cn(
                                    'tabular px-3 py-1.5',
                                    c.numFmt && c.numFmt !== 'dd mmm yyyy hh:mm'
                                      ? 'text-right text-ink'
                                      : 'text-left text-ink',
                                    ok === true && 'font-bold text-st-operating',
                                    ok === false && 'font-bold text-st-breakdown',
                                  )}
                                >
                                  {cell(r[c.key], c.numFmt)}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {s.rows.length > SCREEN_ROWS ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2 print:hidden"
                    onClick={() => setExpanded((e) => ({ ...e, [expKey]: !all }))}
                  >
                    {all ? tr('Tampilkan lebih sedikit') : tr('Tampilkan semua ({0})', s.rows.length)}
                  </Button>
                ) : null}
              </section>
            )
          })}
        </article>
      )}
    </PageBody>
  )
}

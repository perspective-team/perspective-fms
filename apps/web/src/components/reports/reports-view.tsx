'use client'

import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { useBrand } from '@/components/brand/brand-context'
import { PerspectiveMark } from '@/components/brand/logo'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SCREEN_ROWS } from '@/components/ui/show-all'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { type PeriodValue, periodKey } from '@/lib/period-range'
import {
  nextSort,
  type ReportColumn,
  reportCell,
  rowMatches,
  type SortState,
  sortRows,
} from '@/lib/report-table'
import { cn } from '@/lib/utils'
import { HaulTabs, type HaulView } from './haul-section'
import { P2hSessionSheet } from './p2h-session-sheet'

type Sheet = {
  name: string
  note?: string
  /** ringkasan periode: tidak disaring/diurutkan */
  summary?: boolean
  columns: ReportColumn[]
  rows: Record<string, unknown>[]
}

/** Actual vs plan di baris yang sama (sama dengan warna di Excel): true capai, false di bawah. */
function meetsPlan(r: Record<string, unknown>, c: ReportColumn): boolean | null {
  const v = r[c.key]
  const plan = c.planKey ? r[c.planKey] : null
  return typeof v === 'number' && typeof plan === 'number' && plan > 0 ? v >= plan : null
}
/** `haul` null = laporan ini tidak dipisah (P2H, overspeed, atau site tanpa kelompok hauling) */
type Report = { title: string; periodLabel: string; haul: HaulView | null; sheets: Sheet[] }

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

const isNumCol = (c: ReportColumn) => Boolean(c.numFmt && c.numFmt !== 'dd mmm yyyy hh:mm')

export function ReportsView({ siteName }: { siteName: string }) {
  const brand = useBrand()
  const [type, setType] = useState<(typeof TYPES)[number]['key']>('production')
  const [period, setPeriod] = useState<PeriodValue>({ preset: 'today' })
  const [query, setQuery] = useState('')
  const [p2hSession, setP2hSession] = useState<number | null>(null)
  // export dan pratinjau pakai parameter yang sama supaya file sama dengan layar
  const [view, setView] = useState<HaulView>('internal')
  const key = `${periodKey(period)}&haul=${view}`
  const q = useQuery({
    queryKey: ['report', type, key],
    queryFn: () => api<Report>(`/api/reports/${type}?${key}`),
    // tab kelompok tidak hilang selama tab lain dimuat
    placeholderData: (prev, pq) => (pq?.queryKey[1] === type ? prev : undefined),
  })

  return (
    <PageBody className="print:p-0">
      <div className="print:hidden">
        <PageHeader
          title={tr('Laporan')}
          description={tr(
            'Pilih jenis laporan dan periode. Angka sama dengan halaman Performance untuk periode yang sama.',
          )}
          actions={
            <>
              <Button variant="secondary" onClick={() => window.print()} disabled={!q.data}>
                <Printer /> {tr('Cetak / Simpan PDF')}
              </Button>
              <Button asChild>
                <a href={`/api/reports/${type}?${key}&format=xlsx`} download>
                  <FileSpreadsheet /> Export Excel
                </a>
              </Button>
              <Button asChild variant="secondary">
                <a href={`/api/reports/${type}?${key}&format=csv`} download>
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
        <PeriodRange value={period} onChange={setPeriod} />
        <SearchInput value={query} onChange={setQuery} placeholder={tr('Cari di tabel laporan')} />
      </div>
      {q.data?.haul ? (
        <div className="print:hidden">
          <HaulTabs value={view} onChange={setView} />
        </div>
      ) : null}
      {query.trim() ? (
        <p className="-mt-2 text-label text-ink-2 print:hidden">
          {tr('Pencarian dan urutan cuma di layar. Export dan cetak tetap berisi semua baris.')}
        </p>
      ) : null}

      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <article className="flex flex-col gap-6 font-medium">
          {/* kop laporan (tampil di cetak) */}
          <header className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-3">
              <PerspectiveMark className="h-7" />
              <div className="flex flex-col">
                <span className="stretch-wide text-section font-bold text-ink">{brand.name}</span>
                <span className="text-label text-ink-2">{siteName}</span>
              </div>
            </div>
            <div className="flex flex-col items-end">
              <h2 className="text-title font-bold text-ink">{q.data.title}</h2>
              <span className="text-dense text-ink-2">{tr('Periode {0}', q.data.periodLabel)}</span>
            </div>
          </header>
          {q.data.sheets.map((s) => (
            <ReportSheet
              // ganti laporan/periode: urutan dan "Tampilkan semua" kembali ke awal
              key={`${type}:${key}:${s.name}`}
              sheet={s}
              query={query}
              onOpenRow={
                type === 'p2h' && s.columns.some((c) => c.key === 'name')
                  ? (r) =>
                      typeof r.sessionId === 'number' ? () => setP2hSession(r.sessionId as number) : null
                  : undefined
              }
            />
          ))}
        </article>
      )}
      <P2hSessionSheet sessionId={p2hSession} onClose={() => setP2hSession(null)} />
    </PageBody>
  )
}

/**
 * Satu tabel laporan. Cari dan urut cuma mengubah tampilan layar: baris yang tidak cocok disembunyikan di layar
 * tapi tetap ikut tercetak (cetak = semua baris, urutan sesuai urutan di layar). Excel/CSV dibuat server, utuh.
 */
function ReportSheet({
  sheet: s,
  query,
  onOpenRow,
}: {
  sheet: Sheet
  query: string
  /** baris yang bisa dibuka rinciannya: kembalikan aksi, null = baris ini tidak punya rincian */
  onOpenRow?: (r: Record<string, unknown>) => (() => void) | null
}) {
  const [sort, setSort] = useState<SortState>(null)
  const [all, setAll] = useState(false)
  const fixed = s.summary === true
  const rows = fixed ? s.rows : sortRows(s.rows, sort)
  const match = rows.map((r) => fixed || rowMatches(r, s.columns, query))
  const matchCount = match.filter(Boolean).length
  let shown = 0

  return (
    // tabel panjang boleh terpotong antar halaman (dulu seluruh bagian didorong ke halaman 2, halaman 1 kosong);
    // judul tetap menempel ke tabel, satu baris tidak terbelah
    <section>
      <h3 className="mb-2 text-section font-bold text-ink break-after-avoid">{s.name}</h3>
      {s.note ? <p className="-mt-1 mb-2 text-label text-ink-2">{s.note}</p> : null}
      {s.rows.length === 0 ? (
        <EmptyState
          title={tr('Tidak ada data')}
          description={tr('Belum ada data untuk bagian ini di periode terpilih.')}
        />
      ) : (
        <>
          {matchCount === 0 ? (
            <div className="print:hidden">
              <EmptyState
                title={tr('Tidak ada baris yang cocok')}
                description={tr(
                  'Tidak ada baris yang cocok dengan "{0}". Ubah atau hapus pencarian.',
                  query.trim(),
                )}
              />
            </div>
          ) : null}
          <div
            className={cn(
              'overflow-auto rounded-control border border-line print:block print:overflow-visible',
              matchCount === 0 && 'hidden',
            )}
          >
            <table className="w-full text-dense">
              <thead className="bg-surface-1 text-label text-ink">
                <tr className="border-b border-line">
                  {s.columns.map((c) => {
                    const dir = sort?.key === c.key ? sort.dir : null
                    const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={
                          fixed
                            ? undefined
                            : dir === 'asc'
                              ? 'ascending'
                              : dir === 'desc'
                                ? 'descending'
                                : 'none'
                        }
                        className={cn('px-3 py-2 font-semibold', isNumCol(c) ? 'text-right' : 'text-left')}
                      >
                        {fixed ? (
                          c.header
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSort((cur) => nextSort(cur, c.key))}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-sign hover:text-accent-text focus-visible:outline-2 focus-visible:outline-accent-line',
                              isNumCol(c) && 'flex-row-reverse',
                            )}
                          >
                            {c.header}
                            <Icon
                              aria-hidden
                              className={cn(
                                'size-3.5 shrink-0 print:hidden',
                                dir ? 'text-ink' : 'text-ink-3',
                              )}
                            />
                          </button>
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {rows.map((r, i) => {
                  const idx = match[i] ? shown++ : -1
                  // tidak cocok pencarian, atau lewat 50 baris: tersembunyi di layar saja, tetap ikut tercetak
                  const hidden = idx < 0 || (!all && idx >= SCREEN_ROWS)
                  const open = onOpenRow?.(r) ?? null
                  // klik di mana saja di baris; keyboard lewat tombol nama operator (Enter naik ke baris ini)
                  return (
                    <tr
                      // biome-ignore lint/suspicious/noArrayIndexKey: baris laporan statis
                      key={i}
                      onClick={open ?? undefined}
                      className={cn(
                        'break-inside-avoid',
                        hidden && 'hidden print:table-row',
                        open && 'cursor-pointer hover:bg-surface-2',
                      )}
                    >
                      {s.columns.map((c) => {
                        const ok = meetsPlan(r, c)
                        const text = reportCell(r[c.key], c.numFmt)
                        return (
                          <td
                            key={c.key}
                            title={ok === null ? undefined : ok ? tr('Capai plan') : tr('Di bawah plan')}
                            className={cn(
                              'tabular px-3 py-1.5 text-ink',
                              isNumCol(c) ? 'text-right' : 'text-left',
                              ok === true && 'font-bold text-st-operating',
                              ok === false && 'font-bold text-st-breakdown',
                            )}
                          >
                            {open && c.key === 'name' ? (
                              <button
                                type="button"
                                aria-label={tr('Buka rincian P2H {0}', text)}
                                className="text-left font-semibold text-accent-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent-line print:text-ink"
                              >
                                {text}
                              </button>
                            ) : (
                              text
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {matchCount > SCREEN_ROWS ? (
        <Button variant="ghost" size="sm" className="mt-2 print:hidden" onClick={() => setAll((a) => !a)}>
          {all ? tr('Tampilkan lebih sedikit') : tr('Tampilkan semua ({0})', matchCount)}
        </Button>
      ) : null}
    </section>
  )
}

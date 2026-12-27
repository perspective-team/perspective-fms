'use client'

import { fmtDateTime, fmtNumber } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { DangerChip, P2hFindingList } from '@/components/p2h/p2h-findings'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import { P2H_STATE_LABEL, SESSION_SOURCE_LABEL } from '@/lib/attendance'
import { FIT_QUESTIONS } from '@/lib/fit-check'
import { localized, tr } from '@/lib/i18n'
import type { P2hItemAnswer, P2hSessionDetail } from '@/lib/p2h'
import { cn } from '@/lib/utils'

const FIT = localized(FIT_QUESTIONS)

/** Laci rincian P2H satu sesi: dibuka dari baris "P2H per operator" di Laporan P2H & kesiapan kerja. */
export function P2hSessionSheet({ sessionId, onClose }: { sessionId: number | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['report-p2h-session', sessionId],
    queryFn: () => api<P2hSessionDetail>(`/api/reports/p2h/${sessionId}`),
    enabled: sessionId !== null,
  })
  const d = q.data
  return (
    <Sheet open={sessionId !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="w-full gap-0 overflow-y-auto border-line p-0 sm:max-w-[560px]"
        data-testid="p2h-session-sheet"
      >
        {!d ? (
          <div className="p-6">
            <SheetHeader className="sr-only">
              <SheetTitle>{tr('Rincian P2H')}</SheetTitle>
              <SheetDescription>{tr('Memuat')}</SheetDescription>
            </SheetHeader>
            {q.isError ? (
              <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
            ) : (
              <LoadingRows rows={8} />
            )}
          </div>
        ) : (
          <>
            <SheetHeader className="gap-2 border-b border-line p-5">
              <div className="flex flex-wrap items-center gap-2 text-label text-ink-2">
                <span className="tabular">{d.employeeNo ?? '-'}</span>
                <span className="rounded-sign border border-line px-1.5 py-0.5">
                  {tr('Crew {0}', d.crew)}
                </span>
                <span className="rounded-sign border border-line px-1.5 py-0.5">
                  {SESSION_SOURCE_LABEL[d.source]}
                </span>
              </div>
              <SheetTitle className="text-section font-semibold text-ink">{d.operatorName}</SheetTitle>
              <SheetDescription className="text-ui text-ink-2">
                {tr('Rincian P2H {0}, {1} {2}', d.unitId, d.shiftName, d.shiftDate)}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-5 p-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-dense">
                <Item label={tr('Hasil P2H')}>{P2H_STATE_LABEL[d.p2h.state]}</Item>
                <Item label={tr('Waktu P2H')}>{d.p2h.at ? fmtDateTime(d.p2h.at) : '-'}</Item>
                <Item label="Unit">{d.unitId}</Item>
                <Item label={tr('HM awal')}>{d.p2h.hm == null ? '-' : fmtNumber(d.p2h.hm, 1)}</Item>
                {d.p2h.template ? (
                  <Item label={tr('Formulir')} wide>
                    {[d.p2h.template.title, d.p2h.template.docNo, d.p2h.template.revision]
                      .filter(Boolean)
                      .join(', ')}
                  </Item>
                ) : null}
                {d.p2h.note ? (
                  <Item label={tr('Catatan operator')} wide>
                    {d.p2h.note}
                  </Item>
                ) : null}
              </dl>

              <section aria-label={tr('Temuan')} className="flex flex-col gap-2 text-dense">
                <h3 className="text-ui font-semibold text-ink">{tr('Temuan')}</h3>
                {d.p2h.findings.length === 0 ? (
                  <p className="text-ink-2">{tr('Tidak ada temuan.')}</p>
                ) : (
                  <P2hFindingList items={d.p2h.findings} />
                )}
              </section>

              <section aria-label={tr('Checklist P2H')} className="flex flex-col gap-2">
                <h3 className="text-ui font-semibold text-ink">{tr('Checklist P2H')}</h3>
                {d.p2h.state === 'none' ? (
                  <EmptyState
                    title={tr('Belum P2H')}
                    description={tr('Operator belum mengirim P2H di sesi ini.')}
                  />
                ) : d.p2h.items.length === 0 ? (
                  <EmptyState
                    title={tr('Rincian checklist tidak tersedia')}
                    description={tr(
                      'Sesi simulasi atau import hanya menyimpan hasil P2H, tanpa jawaban per poin.',
                    )}
                  />
                ) : (
                  <ChecklistTable items={d.p2h.items} />
                )}
              </section>

              <section aria-label={tr('Kesiapan kerja')} className="flex flex-col gap-2 text-dense">
                <h3 className="text-ui font-semibold text-ink">{tr('Kesiapan kerja')}</h3>
                {d.fit === null ? (
                  <p className="text-ink-2">{tr('Form bugar belum diisi.')}</p>
                ) : (
                  <>
                    <p className="text-ink-2">{tr('Diisi {0}', fmtDateTime(d.fit.at))}</p>
                    <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line">
                      {FIT.map((fq) => {
                        const yes = d.fit?.answers[fq.key] === true
                        const risky = yes === fq.riskyWhen
                        return (
                          <li key={fq.key} className="flex items-center justify-between gap-3 px-3 py-1.5">
                            <span className="text-ink">{fq.label}</span>
                            <span
                              className={cn('shrink-0 font-semibold', risky ? 'text-st-delay' : 'text-ink')}
                            >
                              {risky ? <span aria-hidden>! </span> : null}
                              {yes ? tr('Ya') : tr('Tidak')}
                              {risky ? <span className="sr-only"> ({tr('berisiko')})</span> : null}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && 'col-span-2')}>
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="tabular text-ink">{children}</dd>
    </div>
  )
}

/** Jawaban per poin, dikelompokkan per bagian form. Rusak = ikon X + teks, bukan warna saja. */
function ChecklistTable({ items }: { items: P2hItemAnswer[] }) {
  return (
    <div className="overflow-auto rounded-control border border-line">
      <table className="w-full text-dense">
        <thead className="bg-surface-2 text-label text-ink">
          <tr className="border-b border-line">
            <th className="px-3 py-2 text-left font-semibold">{tr('Poin')}</th>
            <th className="px-3 py-2 text-left font-semibold">{tr('Jawaban')}</th>
            <th className="px-3 py-2 text-left font-semibold">{tr('Kode bahaya')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {items.map((it, i) => (
            <Row
              key={it.key}
              it={it}
              newSection={it.section !== null && it.section !== items[i - 1]?.section}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Row({ it, newSection }: { it: P2hItemAnswer; newSection: boolean }) {
  return (
    <>
      {newSection ? (
        <tr className="bg-surface-2">
          <th
            colSpan={3}
            scope="colgroup"
            className="px-3 py-1.5 text-left text-label font-semibold text-ink-2"
          >
            {it.section}
          </th>
        </tr>
      ) : null}
      <tr className={cn(it.ok === false && 'bg-st-breakdown/10')}>
        <td className="px-3 py-1.5 text-ink">
          {tr(it.label)}
          {it.reason ? <span className="block text-label text-ink-2">{it.reason}</span> : null}
        </td>
        <td className="px-3 py-1.5">
          {it.ok === null ? (
            <span className="text-ink-3">-</span>
          ) : it.ok ? (
            <span className="inline-flex items-center gap-1 text-ink">
              <Check className="size-3.5 text-st-operating" aria-hidden />
              {tr('Baik')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-ink">
              <X className="size-3.5 text-st-breakdown" aria-hidden />
              {tr('Rusak')}
            </span>
          )}
        </td>
        <td className="px-3 py-1.5">
          {it.code && it.action ? (
            <DangerChip code={it.code} action={it.action} />
          ) : (
            <span className="text-ink-3">-</span>
          )}
        </td>
      </tr>
    </>
  )
}

'use client'

import { fmtDuration, fmtNumber, fmtQty, fmtTime, localUnit } from '@fms/domain'
import type { UnitStatus } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { StatusBadge } from '@/components/live/status-badge'
import { P2hFindingList } from '@/components/p2h/p2h-findings'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import {
  ATTENDANCE_TAG_LABEL,
  type AttendanceDetail,
  type AttendanceSessionDetail,
  noteText,
  SESSION_SOURCE_LABEL,
} from '@/lib/attendance'
import { fitRiskLabel } from '@/lib/fit-check'
import { tr } from '@/lib/i18n'
import { materialOf, useMaterials } from '@/lib/materials'
import { STATUS_DOT } from '@/lib/status'
import { cn } from '@/lib/utils'
import { StatusCell } from './attendance-cards'

const SUMMARY_STATUSES: UnitStatus[] = [
  'operating',
  'standby',
  'delay',
  'breakdown',
  'maintenance',
  'offline',
]

export function AttendanceDrawer({
  operatorId,
  query,
  onClose,
}: {
  operatorId: string | null
  /** `date=..&shift=..` atau kosong (shift berjalan) */
  query: string
  onClose: () => void
}) {
  const detail = useQuery({
    queryKey: ['attendance-operator', operatorId, query],
    queryFn: () => api<AttendanceDetail>(`/api/attendance/operator/${operatorId}${query ? `?${query}` : ''}`),
    enabled: operatorId !== null,
  })
  const d = detail.data
  return (
    <Sheet open={operatorId !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-line p-0 sm:max-w-[520px]">
        {!d ? (
          <div className="p-6">
            <SheetHeader className="sr-only">
              <SheetTitle>{tr('Rincian kehadiran')}</SheetTitle>
              <SheetDescription>{tr('Memuat')}</SheetDescription>
            </SheetHeader>
            {detail.isError ? (
              <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />
            ) : (
              <LoadingRows rows={6} />
            )}
          </div>
        ) : (
          <>
            <SheetHeader className="gap-2 border-b border-line p-5">
              <div className="flex flex-wrap items-center gap-2 text-label text-ink-2">
                <span className="tabular">{d.row.employeeNo ?? '-'}</span>
                <span className="rounded-sign border border-line px-1.5 py-0.5">
                  {tr('Crew {0}', d.row.crew)}
                </span>
                {d.row.tag ? (
                  <span className="rounded-sign border border-line px-1.5 py-0.5">
                    {ATTENDANCE_TAG_LABEL[d.row.tag]}
                  </span>
                ) : null}
              </div>
              <SheetTitle className="text-section font-semibold text-ink">{d.row.name}</SheetTitle>
              <SheetDescription asChild>
                <div className="text-ui">
                  <StatusCell status={d.row.status} lateMin={d.row.lateMin} />
                </div>
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-5 p-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-dense">
                <Item label={tr('Unit terjadwal')}>{d.row.scheduledUnitId ?? '-'}</Item>
                <Item label={tr('Unit dipakai')}>{d.row.usedUnitId ?? '-'}</Item>
                <Item label={tr('Masuk|jam')}>{d.row.firstLoginAt ? fmtTime(d.row.firstLoginAt) : '-'}</Item>
                <Item label={tr('Pulang|jam')}>{d.row.lastLogoutAt ? fmtTime(d.row.lastLogoutAt) : '-'}</Item>
                <Item label={tr('Durasi total')}>
                  {d.row.workSeconds === null ? '-' : fmtDuration(d.row.workSeconds)}
                </Item>
                <Item label={tr('Keterangan')}>{noteText(d.row.note)}</Item>
              </dl>

              <section aria-label={tr('Sesi')} className="flex flex-col gap-3">
                <h3 className="text-ui font-semibold text-ink">{tr('Sesi di shift ini')}</h3>
                {d.sessions.length === 0 ? (
                  <p className="rounded-control border border-dashed border-line p-4 text-ui text-ink-2">
                    {tr('Belum login di shift ini.')}
                  </p>
                ) : (
                  d.sessions.map((s) => <SessionCard key={s.id} s={s} />)
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="tabular text-ink">{children}</dd>
    </div>
  )
}

function SessionCard({ s }: { s: AttendanceSessionDetail }) {
  const materials = useMaterials().data?.materials ?? []
  const sum = s.summary
  const statusRows = SUMMARY_STATUSES.map((st) => ({ st, sec: sum?.statusSeconds[st] ?? 0 })).filter(
    (r) => r.sec > 0,
  )
  const statusTotal = statusRows.reduce((a, r) => a + r.sec, 0)
  const hmSource =
    s.hmLogoutSource === 'operator'
      ? tr('diketik operator')
      : s.hmLogoutSource === 'next_operator'
        ? tr('dari HM awal operator berikutnya')
        : s.hmLogoutSource === 'system'
          ? tr('otomatis dari sistem')
          : s.hmLogoutSource === 'dispatcher'
            ? tr('dibetulkan control room')
            : null
  const hm = (v: number | null) => (s.source === 'sim' || v === null ? '-' : fmtNumber(v, 1))
  return (
    <article className="flex flex-col gap-3 rounded-control border border-line p-3">
      <header className="flex flex-wrap items-center gap-2">
        <span className="stretch-condensed text-section font-bold text-ink">{s.unitId}</span>
        <span className="rounded-sign border border-line px-1.5 text-label text-ink-2">
          {SESSION_SOURCE_LABEL[s.source]}
        </span>
        <span className="tabular ml-auto text-dense text-ink">
          {tr('{0} sampai {1}', fmtTime(s.loginAt), s.logoutAt ? fmtTime(s.logoutAt) : tr('sekarang'))}
        </span>
      </header>
      <p className="text-dense text-ink-2">{noteText(s.note)}</p>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-dense">
        <Item label={tr('HM awal')}>{hm(s.hmLogin)}</Item>
        <Item label={tr('HM akhir')}>
          {hm(s.hmLogout)}
          {hmSource && s.hmLogout !== null ? (
            <span className="block text-label text-ink-3">{hmSource}</span>
          ) : null}
        </Item>
      </dl>

      <div className="text-dense">
        <p className="text-label text-ink-2">{tr('P2H')}</p>
        {s.p2h.state === 'none' ? (
          <p className="text-ink-3">{tr('Belum')}</p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="text-ink">
              {s.p2h.failed.length === 0 ? tr('Lolos') : tr('Tidak lolos, unit breakdown')}
            </p>
            <P2hFindingList items={s.p2h.failed} />
            {s.p2h.warnings.length > 0 ? (
              <>
                <p className="text-ink-2">{tr('Boleh jalan, harus diperbaiki:')}</p>
                <P2hFindingList items={s.p2h.warnings} />
              </>
            ) : null}
          </div>
        )}
      </div>

      {s.source === 'tablet' ? (
        <div className="text-dense">
          <p className="text-label text-ink-2">{tr('Bugar selamat')}</p>
          {s.fitRisks === null ? (
            <p className="text-ink-3">{tr('Belum')}</p>
          ) : s.fitRisks.length === 0 ? (
            <p className="text-ink">{tr('Fit')}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {s.fitRisks.map((k) => (
                <li key={k} className="text-st-delay">
                  <span aria-hidden>! </span>
                  {tr(fitRiskLabel(k))}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {sum ? (
        <div className="flex flex-col gap-2 border-t border-line-subtle pt-3 text-dense">
          <p className="text-label text-ink-2">
            {tr('Ringkasan sesi')}
            {s.summaryLive ? <span className="text-ink-3"> {tr('sampai sekarang')}</span> : null}
          </p>
          {sum.unitKind !== 'support' ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="text-ink">
                {sum.unitKind === 'loader' ? tr('Ritase dimuat') : tr('Ritase')}:{' '}
                <span className="tabular font-semibold">{fmtNumber(sum.cycles ?? 0)}</span>
              </span>
              {(sum.production ?? []).map((p) => (
                <span key={p.material} className="tabular text-ink">
                  {materialOf(materials, p.material)?.name ?? p.material}: {fmtQty(p.qty, localUnit(p.unit))}
                </span>
              ))}
            </div>
          ) : null}
          {/* satu baris per status: lencana, batang proporsi sesi, durasi rata kanan */}
          <ul className="flex flex-col gap-1.5">
            {statusRows.map(({ st, sec }) => (
              <li key={st} className="grid grid-cols-[auto_1fr_6rem] items-center gap-3">
                <StatusBadge status={st} fixed />
                <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <span
                    className={cn('block h-full rounded-full', STATUS_DOT[st])}
                    style={{ width: `${(sec / statusTotal) * 100}%` }}
                  />
                </span>
                <span className="tabular text-right text-ink">{fmtDuration(sec)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  )
}

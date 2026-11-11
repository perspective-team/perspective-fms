'use client'

import {
  fmtClock,
  fmtDateShort,
  fmtDateTime,
  fmtDuration,
  fmtNumber,
  fmtPct,
  fmtQty,
  fmtTime,
  fmtWeekday,
} from '@fms/domain'
import type { UnitStatus } from '@fms/shared'
import { CalendarClock, Wrench } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { localized, tr } from '@/lib/i18n'
import { reasonText, type UnitHistory, useUnitHistory } from '@/lib/queries'
import { STATUS_DOT, STATUS_LABEL, STATUS_ORDER } from '@/lib/status'
import { cn } from '@/lib/utils'
import { StatusBadge } from './status-badge'

/** Rentang: Hari ini dan Kemarin = 1 hari (Kemarin mundur 1 hari), sisanya N hari sampai sekarang. */
const RANGES = [
  { key: 'today', label: 'Hari ini', days: 1, offset: 0 },
  { key: 'yesterday', label: 'Kemarin', days: 1, offset: 1 },
  { key: '7', label: '7 hari', days: 7, offset: 0 },
  { key: '14', label: '14 hari', days: 14, offset: 0 },
  { key: '30', label: '30 hari', days: 30, offset: 0 },
] as const
type Range = (typeof RANGES)[number]
const DAY_MS = 86_400_000
const EVENTS_PREVIEW = 20

const BREAKDOWN_STATUS: Record<string, string> = localized({
  reported: 'Dilaporkan',
  acknowledged: 'Diterima',
  mechanic_dispatched: 'Mekanik berangkat',
  in_repair: 'Dalam perbaikan',
  resolved: 'Selesai',
})

const hours = (s: number) => fmtQty(s / 3600, tr('jam'), 1)

/** Tombol + dialog riwayat unit (status per hari, kejadian, breakdown, operator). */
export function UnitHistoryButton({ unitId }: { unitId: string }) {
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<Range>(RANGES[2])
  const { days } = range
  const q = useUnitHistory(unitId, days, open, range.offset)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" className="shrink-0">
          <CalendarClock /> {tr('Riwayat')}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <header className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-line py-3 pr-12 pl-4 sm:pr-14 sm:pl-6">
          <div className="flex min-w-0 flex-col gap-0.5">
            <DialogTitle className="text-title font-semibold text-ink">
              {tr('Riwayat {0}', unitId)}
            </DialogTitle>
            <DialogDescription className="text-dense text-ink-2">
              {q.data
                ? tr('{0} sampai {1} WITA', fmtDateTime(q.data.from), fmtDateTime(q.data.to))
                : tr(range.label)}
            </DialogDescription>
          </div>
          <fieldset className="ml-auto flex gap-1" aria-label={tr('Rentang hari')}>
            {RANGES.map((r) => (
              <Button
                key={r.key}
                size="sm"
                variant={r.key === range.key ? 'default' : 'ghost'}
                aria-pressed={r.key === range.key}
                onClick={() => setRange(r)}
              >
                {tr(r.label)}
              </Button>
            ))}
          </fieldset>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {q.isPending ? (
            <LoadingRows rows={8} />
          ) : q.isError ? (
            <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          ) : (
            <HistoryBody h={q.data} days={days} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-section font-semibold text-ink">{title}</h3>
      {children}
    </section>
  )
}

function HistoryBody({ h, days }: { h: UnitHistory; days: number }) {
  const total = h.totals.reduce((a, t) => a + t.seconds, 0)
  const ritase = h.days.reduce((a, d) => a + d.ritase, 0)
  const byStatus = new Map(h.totals.map((t) => [t.status, t]))
  const present = STATUS_ORDER.filter((s) => byStatus.has(s))
  const opHours = (byStatus.get('operating')?.seconds ?? 0) / 3600
  return (
    <div className="flex flex-col gap-6">
      {/* auto-fit: kartu selalu mengisi penuh satu baris, berapa pun jumlah status yang ada */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
        {present.map((s) => {
          const t = byStatus.get(s)
          const sec = t?.seconds ?? 0
          return (
            <div key={s} className="rounded-control border border-line p-3">
              <StatusBadge status={s} className="text-label text-ink-2" />
              <p className="stretch-condensed tabular text-section font-semibold text-ink">{hours(sec)}</p>
              <p className="tabular text-label text-ink-3">
                {tr('{0} dari total, {1} kali', fmtPct(total ? sec / total : 0), fmtNumber(t?.times ?? 0))}
              </p>
            </div>
          )
        })}
        <div className="rounded-control border border-line p-3">
          <p className="text-label text-ink-2">{tr('Ritase')}</p>
          <p className="stretch-condensed tabular text-section font-semibold text-ink">{fmtNumber(ritase)}</p>
          <p className="tabular text-label text-ink-3">
            {days > 1
              ? tr(
                  '{0} per hari, {1} per jam operasi',
                  fmtNumber(ritase / days, 1),
                  fmtNumber(opHours ? ritase / opHours : 0, 1),
                )
              : tr('{0} per jam operasi', fmtNumber(opHours ? ritase / opHours : 0, 1))}
          </p>
        </div>
        <div className="rounded-control border border-line p-3">
          <p className="text-label text-ink-2">{tr('Breakdown')}</p>
          <p className="stretch-condensed tabular text-section font-semibold text-ink">
            {tr('{0} kali', fmtNumber(h.breakdowns.length))}
          </p>
          <p className="tabular text-label text-ink-3">
            {tr('{0} operator login', fmtNumber(h.operators.length))}
          </p>
        </div>
      </div>

      <Section title={tr('Status per hari')}>
        {total === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={tr('Belum ada log status')}
            description={tr('Unit ini belum mengirim perubahan status dalam rentang ini.')}
          />
        ) : (
          <Timeline h={h} present={present} />
        )}
      </Section>

      <Section title={tr('Kejadian non-operasi')}>
        <EventList events={h.events} />
      </Section>

      <Section title="Breakdown">
        <BreakdownList items={h.breakdowns} />
      </Section>

      <Section title="Operator">
        {h.operators.length === 0 ? (
          <p className="text-dense text-ink-2">
            {tr('Tidak ada login operator di tablet dalam rentang ini.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-dense">
              <thead className="text-label text-ink-2">
                <tr className="border-b border-line">
                  <th className="py-2 pr-3 text-left font-medium">{tr('Nama')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Sesi')}</th>
                  <th className="px-3 py-2 text-right font-medium">{tr('Lama login')}</th>
                  <th className="py-2 pl-3 text-right font-medium">{tr('Login terakhir')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {h.operators.map((o) => (
                  <tr key={o.id}>
                    <td className="py-1.5 pr-3 text-ink">{o.name}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink-2">{fmtNumber(o.sessions)}</td>
                    <td className="tabular px-3 py-1.5 text-right text-ink">{hours(o.seconds)}</td>
                    <td className="tabular py-1.5 pl-3 text-right text-ink-2">
                      {fmtDateTime(o.lastLoginAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  )
}

const TICKS = ['00:00', '06:00', '12:00', '18:00', '24:00']

function Timeline({ h, present }: { h: UnitHistory; present: UnitStatus[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1">
        {present.map((s) => (
          <li key={s}>
            <StatusBadge status={s} className="text-label text-ink-2" />
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5 text-label text-ink-2">
          <span aria-hidden className="size-2 rounded-full border border-line bg-surface-3" />
          {tr('Tidak ada data')}
        </li>
      </ul>
      <div className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-x-2 gap-y-1 sm:grid-cols-[6.5rem_1fr_3.5rem]">
        <span />
        <div className="relative h-4 text-label text-ink-3">
          {TICKS.map((t, i) => (
            <span
              key={t}
              className={cn(
                'tabular absolute top-0',
                i === 0 ? 'left-0' : i === TICKS.length - 1 ? 'right-0' : '-translate-x-1/2',
                i % 2 === 1 && 'max-sm:hidden',
              )}
              style={
                i > 0 && i < TICKS.length - 1 ? { left: `${(i / (TICKS.length - 1)) * 100}%` } : undefined
              }
            >
              {fmtClock(t)}
            </span>
          ))}
        </div>
        <span className="text-right text-label text-ink-3">{tr('Ritase')}</span>
        {h.days.map((d) => {
          const start = new Date(d.start).getTime()
          const pct = (iso: string) => ((new Date(iso).getTime() - start) / DAY_MS) * 100
          const future = 100 - pct(d.end)
          return (
            <DayRow key={d.date} label={d.start} ritase={d.ritase}>
              {d.segments.map((s) => (
                <span
                  key={s.from}
                  title={`${STATUS_LABEL[s.status]} ${tr('{0} sampai {1}', fmtTime(s.from), fmtTime(s.to))}`}
                  className={cn(
                    'absolute inset-y-0',
                    STATUS_DOT[s.status],
                    s.status === 'offline' && 'opacity-60',
                  )}
                  style={{ left: `${pct(s.from)}%`, width: `${pct(s.to) - pct(s.from)}%` }}
                />
              ))}
              {future > 0.1 ? (
                <span
                  className="absolute inset-y-0 right-0 border-l border-dashed border-line bg-surface-1"
                  style={{ width: `${future}%` }}
                />
              ) : null}
            </DayRow>
          )
        })}
      </div>
      <p className="text-label text-ink-3">
        {tr('Potongan di bawah 5 menit digabung ke status sekitarnya. Total jam di atas dihitung persis.')}
      </p>
    </div>
  )
}

function DayRow({ label, ritase, children }: { label: string; ritase: number; children: React.ReactNode }) {
  return (
    <>
      <span className="truncate text-label text-ink-2">
        <span className="max-sm:hidden">{fmtWeekday(label)} </span>
        <span className="tabular text-ink">{fmtDateShort(label)}</span>
      </span>
      <div className="relative h-6 overflow-hidden rounded-sign bg-surface-3">{children}</div>
      <span className="tabular text-right text-dense text-ink">{fmtNumber(ritase)}</span>
    </>
  )
}

function EventList({ events }: { events: UnitHistory['events'] }) {
  const [all, setAll] = useState(false)
  if (events.length === 0)
    return (
      <p className="text-dense text-ink-2">
        {tr('Tidak ada delay, standby, atau breakdown 5 menit ke atas.')}
      </p>
    )
  const shown = all ? events : events.slice(0, EVENTS_PREVIEW)
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-140 text-dense">
          <thead className="text-label text-ink-2">
            <tr className="border-b border-line">
              <th className="py-2 pr-3 text-left font-medium">{tr('Mulai')}</th>
              <th className="px-3 py-2 text-right font-medium">{tr('Durasi')}</th>
              <th className="px-3 py-2 text-left font-medium">Status</th>
              <th className="py-2 pl-3 text-left font-medium">Operator</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {shown.map((e) => (
              <tr key={e.startedAt}>
                <td className="tabular py-1.5 pr-3 whitespace-nowrap text-ink-2">
                  {fmtDateTime(e.startedAt)}
                </td>
                <td className="tabular px-3 py-1.5 text-right whitespace-nowrap text-ink">
                  {fmtDuration(e.seconds)}
                  {e.ongoing ? <span className="ml-1 text-label text-ink-3">{tr('berjalan')}</span> : null}
                </td>
                <td className="px-3 py-1.5">
                  <StatusBadge status={e.status} reason={reasonText(e.reasonCode, e.reasonName)} />
                </td>
                <td className="py-1.5 pl-3 text-ink-2">{e.operatorName ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {events.length > EVENTS_PREVIEW ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(!all)}>
          {all ? tr('Tampilkan lebih sedikit') : tr('Tampilkan semua ({0})', events.length)}
        </Button>
      ) : null}
    </div>
  )
}

function BreakdownList({ items }: { items: UnitHistory['breakdowns'] }) {
  if (items.length === 0)
    return <p className="text-dense text-ink-2">{tr('Tidak ada breakdown dalam rentang ini.')}</p>
  const hm = (n: number | null) => (n != null ? fmtNumber(n, 1) : '-')
  return (
    <ul className="grid gap-2 lg:grid-cols-2">
      {items.map((b) => (
        <li key={b.id} className="flex flex-col gap-2 rounded-control border border-line p-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <Wrench className="size-4 shrink-0 self-center text-st-breakdown" aria-hidden />
            <span className="text-ui font-semibold text-ink">{b.categoryName}</span>
            <span
              className={cn(
                'rounded-sign border px-1.5 py-0.5 text-label',
                b.status === 'resolved' ? 'border-line text-ink-2' : 'border-st-breakdown/60 text-ink',
              )}
            >
              {BREAKDOWN_STATUS[b.status] ?? b.status}
            </span>
            <span className="tabular ml-auto text-dense text-ink">
              {fmtDuration(b.seconds)}
              {b.resolvedAt ? null : <span className="ml-1 text-label text-ink-3">{tr('berjalan')}</span>}
            </span>
          </div>
          {b.description ? <p className="text-dense text-ink-2">{b.description}</p> : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense sm:grid-cols-[auto_1fr_auto_1fr]">
            <dt className="text-ink-2">{tr('Dilaporkan')}</dt>
            <dd className="tabular text-ink">{fmtDateTime(b.reportedAt)}</dd>
            <dt className="text-ink-2">{tr('Selesai')}</dt>
            <dd className="tabular text-ink">{b.resolvedAt ? fmtDateTime(b.resolvedAt) : '-'}</dd>
            <dt className="text-ink-2">{tr('Lokasi')}</dt>
            <dd className="text-ink">{b.locationLabel ?? '-'}</dd>
            <dt className="text-ink-2">{tr('Mekanik')}</dt>
            <dd className="text-ink">{b.assignedTo ?? '-'}</dd>
            <dt className="text-ink-2">{tr('HM lapor')}</dt>
            <dd className="tabular text-ink">{hm(b.hmAtReport)}</dd>
            <dt className="text-ink-2">{tr('HM selesai')}</dt>
            <dd className="tabular text-ink">{hm(b.hmAtResolve)}</dd>
            <dt className="text-ink-2">{tr('Mesin hidup')}</dt>
            <dd className="tabular text-ink">
              {b.engineSeconds != null ? fmtDuration(b.engineSeconds) : '-'}
            </dd>
            <dt className="text-ink-2">Operator</dt>
            <dd className="text-ink">{b.operatorName ?? '-'}</dd>
          </dl>
        </li>
      ))}
    </ul>
  )
}

'use client'

import { fmtDateTime, fmtDuration, fmtNumber, fmtQty, fmtTime, fmtTimeSec, shiftAt } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { History, MessageSquare, Send } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { LoadBadge } from '@/components/live/load-badge'
import { ActivityBadge, StatusBadge } from '@/components/live/status-badge'
import { OperatorAvatar } from '@/components/operators/operator-avatar'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { liveOperator } from '@/lib/live/operator'
import { siteNow, useUnits } from '@/lib/live/store'
import { photoUrl } from '@/lib/operator-photo'
import {
  reasonText,
  useFleets,
  useOperators,
  useReasonName,
  useUnitAssign,
  useUnitStats,
  useUnitsMaster,
} from '@/lib/queries'
import { CLASS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { AssignDialog, PendingAssignLine } from './unit-assign'
import { UnitMiniMap } from './unit-mini-map'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="shrink-0 text-dense text-ink-2">{label}</dt>
      <dd className="tabular min-w-0 text-right text-dense text-ink">{children}</dd>
    </div>
  )
}

/** Kolom kiri halaman detail: identitas + keadaan unit sekarang, selalu live (tidak ikut periode). */
const GRID_COLS = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3']

export function UnitLiveColumn({
  unitId,
  canChat,
  canDispatch,
  canPlayback,
}: {
  unitId: string
  canChat: boolean
  canDispatch: boolean
  canPlayback: boolean
}) {
  const buttons = [canChat, canDispatch, canPlayback].filter(Boolean).length
  const u = useUnits((s) => s.units[unitId])
  const master = useUnitsMaster().data?.find((m) => m.id === unitId)
  const fleets = useFleets()
  const operators = useOperators()
  const stats = useUnitStats(unitId)
  const reasonName = useReasonName(u?.rs)
  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  const crew = shiftAt(siteNow()).code === 'DS' ? 'A' : 'B'
  const operator = liveOperator({
    loggedIn: u?.loggedIn,
    operatorId: u?.operatorId,
    names,
    rosterName: crew === 'A' ? master?.crewAName : master?.crewBName,
  })
  const loggedOp = u?.loggedIn ? operators.data?.find((o) => o.id === u.operatorId) : undefined
  const loginAt = u?.loginAt ?? stats.data?.loginAt
  const fleetId = u ? u.fl : (master?.fleetId ?? null)
  const fleet = fleets.data?.find((f) => f.id === fleetId)
  const hm = u?.hm ?? stats.data?.hmLast
  const over = u?.limit != null && u.spd > u.limit
  const hauler = isHauler(master?.cls)
  const [assignOpen, setAssignOpen] = useState(false)
  const assign = useUnitAssign(hauler ? unitId : null)
  const pending = assign.data?.assignment?.pending

  return (
    // lg: menempel setinggi layar dan menggulir sendiri. 126px = bar atas 52 + gutter atas 20 + tautan "Daftar unit" 18 + gap 16 + gutter bawah 20.
    <section
      aria-label={tr('Keadaan {0} sekarang', unitId)}
      className="flex flex-col overflow-hidden rounded-control border border-line bg-surface-1 lg:sticky lg:top-[54px] lg:h-[calc(100dvh-126px)]"
    >
      <header className="flex flex-col gap-1 border-b border-line px-4 py-3">
        <h1 className="stretch-condensed text-title font-semibold text-ink">{unitId}</h1>
        <p className="text-dense text-ink-2">
          {master
            ? [CLASS_LABEL[master.cls] ?? master.cls, `${master.brand} ${master.model}`, master.year]
                .filter(Boolean)
                .join(', ')
            : tr('Memuat data unit')}
        </p>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
        {u ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusBadge status={u.st} reason={reasonText(u.rs, reasonName)} className="text-dense" />
            {u.act && (u.st === 'operating' || u.st === 'delay') ? <ActivityBadge activity={u.act} /> : null}
            {isHauler(master?.cls) ? <LoadBadge loaded={u.ld} /> : null}
          </div>
        ) : (
          <p className="text-ui text-ink-2">
            {tr('Belum ada data live dari unit ini. Data muncul begitu GPS unit mengirim posisi.')}
          </p>
        )}

        <dl className="divide-y divide-line-subtle">
          {u ? (
            <>
              <Row label={tr('Status sejak')}>
                {u.since
                  ? `${fmtTimeSec(u.since)} (${fmtDuration((siteNow().getTime() - new Date(u.since).getTime()) / 1000)})`
                  : '-'}
              </Row>
              <Row label={tr('Speed')}>
                <span className={cn(over && 'text-sev-serious')}>{fmtQty(u.spd, tr('km/jam'))}</span>{' '}
                <span className="text-ink-3">
                  {u.limit != null ? tr('Batas {0} km/jam', u.limit) : tr('Di luar jalan')}
                </span>
              </Row>
            </>
          ) : null}
          <Row label={tr('Operator')}>
            {loggedOp ? (
              <OperatorAvatar
                name={loggedOp.name}
                src={photoUrl(loggedOp.id, loggedOp.photoUpdatedAt)}
                className="mr-1.5 size-6 align-middle text-label"
              />
            ) : null}
            {operator.name ?? '-'}{' '}
            {operator.name && !operator.scheduled && loginAt ? (
              <span className="text-ink-3">{tr('login {0}', fmtTime(loginAt))}</span>
            ) : operator.scheduled && operator.name ? (
              <span className="text-label text-ink-3">{tr('terjadwal')}</span>
            ) : null}
          </Row>
          <Row label={tr('Fleet')}>{fleet?.name ?? '-'}</Row>
          {fleet && fleet.loaderUnitId !== unitId ? (
            <Row label={tr('Excavator')}>
              <Link
                href={`/units/${fleet.loaderUnitId}`}
                className="underline decoration-line underline-offset-2 hover:decoration-ink"
              >
                {fleet.loaderUnitId}
              </Link>
            </Row>
          ) : null}
          {hauler && assign.data?.assignment?.dump ? (
            <Row label={tr('Dumping')}>
              {assign.data.assignment.dump.name}
              {assign.data.assignment.dumpOverridden ? (
                <span className="text-ink-3"> {tr('(diubah)')}</span>
              ) : null}
            </Row>
          ) : null}
          {pending ? <PendingAssignLine pending={pending} canCancel={canDispatch} className="py-2" /> : null}
          <Row label={tr('Fuel rate')}>{u?.fuelLph != null ? fmtQty(u.fuelLph, tr('L/jam'), 1) : '-'}</Row>
          <Row label="HM">{hm != null ? fmtNumber(hm, 1) : '-'}</Row>
          {/* HMBD = HM yang dicatat saat breakdown terakhir dilaporkan (snapshot), bukan jam perbaikan */}
          <Row label={tr('HM saat breakdown terakhir')}>
            {stats.data?.hmBreakdown != null ? (
              <>
                {fmtNumber(stats.data.hmBreakdown, 1)}
                {stats.data.hmBreakdownAt ? (
                  <span className="block text-label text-ink-3">
                    {tr('dilaporkan {0}', fmtDateTime(stats.data.hmBreakdownAt))}
                  </span>
                ) : null}
                {stats.data.hmBreakdownEngineSeconds != null ? (
                  <span className="block text-label text-ink-3">
                    {tr('Mesin hidup saat breakdown {0}', fmtDuration(stats.data.hmBreakdownEngineSeconds))}
                  </span>
                ) : null}
              </>
            ) : (
              '-'
            )}
          </Row>
          {master?.ratedPayloadT != null ? (
            <Row label={tr('Payload nominal')}>{fmtQty(master.ratedPayloadT, 't')}</Row>
          ) : null}
        </dl>

        <UnitMiniMap unitId={unitId} />
      </div>

      {buttons > 0 ? (
        <footer className={cn('grid gap-2 border-t border-line p-3', GRID_COLS[buttons])}>
          {canChat ? (
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/chat?unit=${unitId}`}>
                <MessageSquare /> {tr('Chat')}
              </Link>
            </Button>
          ) : null}
          {canDispatch && hauler ? (
            <Button variant="secondary" size="sm" onClick={() => setAssignOpen(true)}>
              <Send /> {tr('Assign')}
            </Button>
          ) : canDispatch ? (
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/dispatch?unit=${unitId}`}>
                <Send /> {tr('Dispatch')}
              </Link>
            </Button>
          ) : null}
          {canPlayback ? (
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/playback?unit=${unitId}`}>
                <History /> {tr('Playback')}
              </Link>
            </Button>
          ) : null}
        </footer>
      ) : null}
      {canDispatch && hauler ? (
        <AssignDialog unitId={unitId} open={assignOpen} onOpenChange={setAssignOpen} />
      ) : null}
    </section>
  )
}

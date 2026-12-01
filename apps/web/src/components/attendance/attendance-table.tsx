'use client'

import { fmtDuration, fmtNumber, fmtTime } from '@fms/domain'
import { Badge } from '@/components/live/status-badge'
import { useShowAll } from '@/components/ui/show-all'
import {
  ATTENDANCE_TAG_LABEL,
  type AttendanceRow,
  noteText,
  P2H_STATE_LABEL,
  type P2hState,
} from '@/lib/attendance'
import { tr } from '@/lib/i18n'
import type { Tone } from '@/lib/status'
import { cn } from '@/lib/utils'
import { StatusCell } from './attendance-cards'

const P2H_TONE: Record<P2hState, Tone> = { pass: 'operating', fail: 'breakdown', none: 'neutral' }

const num = (v: number | null) => (v === null ? '-' : fmtNumber(v, 1))

export function AttendanceTable({
  rows,
  label,
  selected,
  onOpen,
}: {
  rows: AttendanceRow[]
  label: string
  selected: string | null
  onOpen: (operatorId: string) => void
}) {
  const th = 'px-3 py-2 font-medium whitespace-nowrap'
  const { visible, toggle } = useShowAll(rows)
  return (
    <>
      <div className="overflow-x-auto rounded-control border border-line bg-surface-1">
        <table aria-label={label} className="w-full border-separate border-spacing-0 text-dense">
          <thead className="text-left text-label text-ink-2">
            <tr>
              <th scope="col" className={cn(th, 'sticky left-0 z-10 border-b border-line bg-surface-1')}>
                {tr('Operator')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1')}>
                {tr('Unit terjadwal')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1')}>
                {tr('Unit dipakai')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1 text-right')}>
                {tr('Masuk|jam')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1')}>
                {tr('Status')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1')}>
                {tr('P2H')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1 text-right')}>
                {tr('HM awal')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1 text-right')}>
                {tr('Pulang|jam')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1 text-right')}>
                {tr('HM akhir')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1 text-right')}>
                {tr('Durasi')}
              </th>
              <th scope="col" className={cn(th, 'border-b border-line bg-surface-1')}>
                {tr('Keterangan')}
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const on = selected === r.operatorId
              const td = cn(
                'border-b border-line-subtle px-3 py-2',
                on ? 'bg-surface-3' : 'group-hover:bg-surface-2',
              )
              return (
                <tr
                  key={r.operatorId}
                  tabIndex={0}
                  aria-label={tr('Rincian {0}', r.name)}
                  onClick={() => onOpen(r.operatorId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onOpen(r.operatorId)
                    }
                  }}
                  className="group cursor-pointer outline-none focus-visible:[&>td]:bg-surface-2"
                >
                  <th
                    scope="row"
                    className={cn(
                      td,
                      'sticky left-0 z-10 text-left font-normal',
                      on ? 'bg-surface-3' : 'bg-surface-1 group-hover:bg-surface-2',
                    )}
                  >
                    <span className="block font-semibold whitespace-nowrap text-ink">{r.name}</span>
                    <span className="tabular block text-label text-ink-3">{r.employeeNo ?? '-'}</span>
                  </th>
                  <td className={cn(td, 'whitespace-nowrap text-ink-2')}>{r.scheduledUnitId ?? '-'}</td>
                  <td className={cn(td, 'whitespace-nowrap')}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-semibold text-ink">{r.usedUnitId ?? '-'}</span>
                      {r.tag ? (
                        <span className="rounded-sign border border-line px-1.5 text-label text-ink-2">
                          {ATTENDANCE_TAG_LABEL[r.tag]}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className={cn(td, 'tabular text-right text-ink')}>
                    {r.firstLoginAt ? fmtTime(r.firstLoginAt) : '-'}
                  </td>
                  <td className={td}>
                    <StatusCell status={r.status} lateMin={r.lateMin} fixed />
                  </td>
                  <td className={td}>
                    <Badge tone={P2H_TONE[r.p2h]} fixed>
                      {P2H_STATE_LABEL[r.p2h]}
                    </Badge>
                  </td>
                  <td className={cn(td, 'tabular text-right text-ink-2')}>{num(r.hmStart)}</td>
                  <td className={cn(td, 'tabular text-right text-ink')}>
                    {r.lastLogoutAt ? fmtTime(r.lastLogoutAt) : '-'}
                  </td>
                  <td className={cn(td, 'tabular text-right text-ink-2')}>{num(r.hmEnd)}</td>
                  <td className={cn(td, 'tabular text-right whitespace-nowrap text-ink')}>
                    {r.workSeconds === null ? '-' : fmtDuration(r.workSeconds)}
                  </td>
                  <td className={cn(td, 'min-w-[160px] text-ink-2')}>{noteText(r.note)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {toggle}
    </>
  )
}

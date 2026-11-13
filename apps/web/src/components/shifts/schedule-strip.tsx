'use client'

import { fmtTime, fmtWeekday, type ShiftInfo, startOfSiteDay } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { lengthLabel } from './describe'
import { SEGMENT_CLASS } from './shift-timeline'

const H = 3_600_000

/**
 * Pratinjau jadwal lama vs baru di rentang `[from, to)`: satu baris per jadwal, segmen per shift berlabel
 * jam mulai sampai selesai. Shift transisi (mulai `transitionStart` di baris baru) diberi garis aksen +
 * label panjangnya. Garis tengah malam berlabel nama hari.
 */
export function ScheduleStrip({
  from,
  to,
  rows,
  transitionStart,
  description,
}: {
  from: Date
  to: Date
  rows: { label: string; shifts: ShiftInfo[] }[]
  transitionStart: string
  description: string
}) {
  const span = to.getTime() - from.getTime()
  const pos = (t: number) =>
    ((Math.min(Math.max(t, from.getTime()), to.getTime()) - from.getTime()) / span) * 100
  const midnights: Date[] = []
  for (let d = startOfSiteDay(new Date(from.getTime() + 24 * H)); d < to; ) {
    if (d > from) midnights.push(d)
    d = startOfSiteDay(new Date(d.getTime() + 26 * H))
  }
  const firstDayEnd = midnights[0]?.getTime() ?? to.getTime()
  const transitionAt = new Date(transitionStart).getTime()

  return (
    <div role="img" aria-label={description} className="flex flex-col gap-3.5">
      <div aria-hidden className="grid grid-cols-[112px_1fr] gap-3">
        <span />
        <div className="relative h-4">
          {pos(firstDayEnd) - pos(from.getTime()) > 12 ? (
            <span className="absolute left-0 text-label text-ink-3">{fmtWeekday(from)}</span>
          ) : null}
          {midnights.map((m) => (
            <span
              key={m.toISOString()}
              className="absolute pl-1.5 text-label text-ink-3"
              style={{ left: `${pos(m.getTime())}%` }}
            >
              {fmtWeekday(m)}
            </span>
          ))}
        </div>
      </div>
      {rows.map((row, ri) => (
        <div key={row.label} aria-hidden className="grid grid-cols-[112px_1fr] items-center gap-3">
          <span className="text-dense font-medium text-ink-2">{row.label}</span>
          <div className="relative h-11 rounded-control border border-line bg-surface-1">
            {/* tanda tengah malam di luar segmen (atas dan bawah) supaya teks segmen tidak tertimpa */}
            {midnights.flatMap((m) =>
              ['-top-2', '-bottom-2'].map((edge) => (
                <span
                  key={`${m.toISOString()}${edge}`}
                  className={cn('absolute h-2 w-px bg-ink-3', edge)}
                  style={{ left: `${pos(m.getTime())}%` }}
                />
              )),
            )}
            {row.shifts.map((s) => {
              const left = pos(s.start.getTime())
              const width = pos(s.end.getTime()) - left
              if (width <= 0) return null
              const isTransition = ri > 0 && s.start.getTime() === transitionAt
              return (
                <div
                  key={`${s.code}-${s.start.toISOString()}`}
                  data-transition={isTransition || undefined}
                  className={cn(
                    'absolute inset-y-0 flex flex-col justify-center overflow-hidden px-2',
                    SEGMENT_CLASS[s.code],
                    isTransition && 'z-10 outline-2 -outline-offset-2 outline-accent-line',
                  )}
                  style={{ left: `${left}%`, width: `${width}%` }}
                >
                  {width >= 9 ? (
                    <>
                      <span className="truncate text-label font-medium tabular-nums text-ink">
                        {fmtTime(s.start)} {tr('sampai')} {fmtTime(s.end)}
                      </span>
                      {isTransition ? (
                        <span className="truncate text-label font-semibold text-accent-text">
                          {tr('Transisi {0}', lengthLabel(s.end.getTime() - s.start.getTime()))}
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

'use client'

import { fmtClock, SHIFT_NAMES, type ShiftChangeInput } from '@fms/domain'
import type { ShiftCode } from '@fms/shared'
import { tr, trData } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const DAY = 24 * 60
const TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24]

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Potong rentang menit (boleh lewat tengah malam) jadi potongan di dalam 0..1440. */
function pieces(start: number, end: number): [number, number][] {
  if (end <= DAY) return [[start, end]]
  return [
    [start, DAY],
    [0, end - DAY],
  ]
}

export const SEGMENT_CLASS: Record<ShiftCode, string> = {
  DS: 'border-t-2 border-shift-ds bg-shift-ds/20',
  NS: 'border-t-2 border-shift-ns bg-shift-ns/20',
}

const pct = (min: number) => `${(min / DAY) * 100}%`

/**
 * Garis waktu 24 jam satu versi jadwal: segmen Shift Siang / Shift Malam (Shift Malam terbelah di tengah
 * malam), pita ISHOMA berlabel, tick tiap 3 jam. Semua segmen berlabel teks, tidak hanya warna.
 */
export function ShiftTimeline({
  version,
  ishomaWindowMin,
}: {
  version: ShiftChangeInput
  ishomaWindowMin: number
}) {
  const ds = minutes(version.dsStart)
  const ns = minutes(version.nsStart)
  const shifts: { code: ShiftCode; start: number; end: number }[] = [
    { code: 'DS', start: ds, end: ns },
    { code: 'NS', start: ns, end: ds + DAY },
  ]
  const dsIsh = minutes(version.dsIshomaStart)
  let nsIsh = minutes(version.nsIshomaStart)
  if (nsIsh < ns) nsIsh += DAY
  const ishoma = [
    ...pieces(dsIsh, Math.min(dsIsh + ishomaWindowMin, ns)),
    ...pieces(nsIsh, Math.min(nsIsh + ishomaWindowMin, ds + DAY)),
  ]
  const label = tr(
    'Shift Siang {0} sampai {1}, Shift Malam {1} sampai {0}, ISHOMA {2} dan {3}.',
    fmtClock(version.dsStart),
    fmtClock(version.nsStart),
    fmtClock(version.dsIshomaStart),
    fmtClock(version.nsIshomaStart),
  )

  return (
    <div role="img" aria-label={label} className="flex flex-col gap-1.5">
      <div className="relative h-10 overflow-hidden rounded-control border border-line bg-surface-1">
        {shifts.flatMap((s) =>
          pieces(s.start, s.end).map(([a, b]) => (
            <div
              key={`${s.code}-${a}`}
              className={cn(
                'absolute inset-y-0 flex items-center overflow-hidden px-2',
                SEGMENT_CLASS[s.code],
              )}
              style={{ left: pct(a), width: pct(b - a) }}
            >
              {b - a >= 150 ? (
                <span className="truncate text-label font-medium text-ink">
                  {trData(SHIFT_NAMES[s.code])}
                </span>
              ) : null}
            </div>
          )),
        )}
      </div>
      <div className="relative h-5">
        {ishoma.map(([a, b]) => (
          <div
            key={`ish-${a}`}
            className="absolute inset-y-0 flex items-center justify-center overflow-hidden rounded-sign border border-line bg-surface-3"
            style={{ left: pct(a), width: pct(b - a) }}
          >
            {b - a >= 60 ? <span className="truncate px-1 text-label text-ink-2">ISHOMA</span> : null}
          </div>
        ))}
      </div>
      <div aria-hidden className="relative h-4">
        {TICKS.map((h) => (
          <span
            key={h}
            className={cn(
              'absolute top-0 text-label tabular-nums text-ink-3',
              h === 0 ? 'translate-x-0' : h === 24 ? '-translate-x-full' : '-translate-x-1/2',
            )}
            style={{ left: pct(h * 60) }}
          >
            {fmtClock(`${String(h).padStart(2, '0')}:00`)}
          </span>
        ))}
      </div>
    </div>
  )
}

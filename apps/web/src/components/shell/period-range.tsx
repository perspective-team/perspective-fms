'use client'

import { TZDate } from '@date-fns/tz'
import { currentShiftSchedule, fmtDateTime, shiftAtIn, siteTimeZone, tzLabel } from '@fms/domain'
import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DayPicker } from '@/components/ui/day-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import {
  clampRange,
  defaultShortcuts,
  MAX_RANGE_MS,
  type PeriodValue,
  type RangeShortcut,
  rangeError,
} from '@/lib/period-range'
import { useMounted } from '@/lib/use-mounted'
import { cn } from '@/lib/utils'

type Parts = { date: string; time: string }

const pad = (n: number) => String(n).padStart(2, '0')

/** Instan -> tanggal + jam di zona site (yang dilihat user). */
function toParts(at: Date): Parts {
  const l = new TZDate(at.getTime(), siteTimeZone())
  return {
    date: `${l.getFullYear()}-${pad(l.getMonth() + 1)}-${pad(l.getDate())}`,
    time: `${pad(l.getHours())}:${pad(l.getMinutes())}`,
  }
}

function fromParts(p: Parts): Date | null {
  const [y, mo, d] = p.date.split('-').map(Number)
  const [h, mi] = p.time.split(':').map(Number)
  if (!y || !mo || !d || h === undefined || mi === undefined || Number.isNaN(h + mi)) return null
  return new Date(new TZDate(y, mo - 1, d, h, mi, 0, siteTimeZone()).getTime())
}

const BTN = 'tabular inline-flex h-8 items-center gap-2 rounded-control border px-3 text-dense'
const ON = 'border-accent-line/60 bg-surface-3 text-ink'
const OFF = 'border-line text-ink-2 hover:bg-surface-2'
const FIELD =
  'tabular h-9 rounded-control border border-line bg-surface-1 px-2.5 text-dense text-ink dark:scheme-dark light:scheme-light focus-visible:border-accent-line focus-visible:outline-none'

/**
 * Filter waktu global: Shift ini, Hari ini, Rentang tanggal (tanggal + jam, dengan jalan pintas). `days` menambah
 * Pilih hari: satu hari produksi penuh.
 * Validasi: dua ujung wajib, awal tidak di masa depan, akhir sesudah awal, panjang maksimal `maxMs`;
 * akhir di masa depan dipotong ke sekarang. Kirim ke API lewat `periodParams`.
 */
export function PeriodRange({
  value,
  onChange,
  maxMs = MAX_RANGE_MS,
  shortcuts,
  days = false,
}: {
  value: PeriodValue
  onChange: (v: PeriodValue) => void
  /** batas panjang rentang (Playback lebih pendek dari laporan) */
  maxMs?: number
  /** jalan pintas di popup; bawaan Kemarin, 7 hari, 30 hari, Bulan ini (yang melebihi `maxMs` disembunyikan) */
  shortcuts?: (now: Date) => RangeShortcut[]
  /** tampilkan Pilih hari */
  days?: boolean
}) {
  const mounted = useMounted()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<Parts>({ date: '', time: '00:00' })
  const [to, setTo] = useState<Parts>({ date: '', time: '00:00' })
  const now = siteNow()
  const today = toParts(now).date
  const f = fromParts(from)
  const t = fromParts(to)
  const error = rangeError(f, t, now, maxMs)
  const chips = (shortcuts ?? defaultShortcuts)(now).filter(
    (s) => rangeError(s.from, s.to, now, maxMs) == null,
  )
  const custom = value.preset === 'custom' ? value : null
  // hari produksi berjalan: jam 02.00 masih ikut tanggal kemarin
  const prodDay = shiftAtIn(currentShiftSchedule(), now).shiftDate

  const apply = (a: Date, b: Date) => {
    onChange({ preset: 'custom', ...clampRange(a, b, siteNow()) })
    setOpen(false)
  }
  const onOpen = (o: boolean) => {
    if (o) {
      // isi awal: rentang terpilih, atau sejak awal hari ini (dipotong ke batas panjang) sampai sekarang
      const start =
        custom?.from ??
        new Date(Math.max(fromParts({ date: today, time: '00:00' })?.getTime() ?? 0, now.getTime() - maxMs))
      setFrom(toParts(start))
      setTo(toParts(custom?.to ?? now))
    }
    setOpen(o)
  }

  return (
    <fieldset className="flex flex-wrap items-center gap-1">
      <legend className="sr-only">{tr('Periode')}</legend>
      {(
        [
          ['shift', tr('Shift ini')],
          ['today', tr('Hari ini')],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value.preset === key}
          onClick={() => onChange({ preset: key })}
          className={cn(BTN, value.preset === key ? ON : OFF)}
        >
          {label}
        </button>
      ))}
      {days ? (
        <DayPicker
          value={value.preset === 'day' ? value.date : null}
          today={prodDay}
          onChange={(date) => onChange(date === prodDay ? { preset: 'today' } : { preset: 'day', date })}
          className={cn(BTN, value.preset === 'day' ? ON : OFF)}
        />
      ) : null}
      <Popover open={open} onOpenChange={onOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-pressed={custom != null} className={cn(BTN, custom ? ON : OFF)}>
            <CalendarClock className="size-4 shrink-0" aria-hidden />
            {custom ? (
              mounted ? (
                tr('{0} sampai {1}', fmtDateTime(custom.from), fmtDateTime(custom.to))
              ) : (
                <span className="inline-block w-64">&nbsp;</span>
              )
            ) : (
              tr('Rentang tanggal')
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-80 flex-col gap-4 p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-ui font-semibold text-ink">{tr('Rentang tanggal')}</p>
            <span className="text-label text-ink-3">{tzLabel()}</span>
          </div>
          {chips.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => apply(s.from, s.to)}
                  className={cn(BTN, OFF, 'h-7 px-2.5')}
                >
                  {s.label}
                </button>
              ))}
            </div>
          ) : null}
          {(
            [
              [tr('Dari'), from, setFrom, undefined],
              // tanggal akhir tidak bisa dipilih sebelum tanggal awal
              [tr('Sampai'), to, setTo, from.date || undefined],
            ] as const
          ).map(([label, p, set, min]) => (
            <fieldset key={label} className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-label text-ink-2">{label}</legend>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <input
                  type="date"
                  aria-label={tr('Tanggal {0}', label.toLowerCase())}
                  value={p.date}
                  min={min}
                  max={today}
                  onChange={(e) => set({ ...p, date: e.target.value })}
                  className={FIELD}
                />
                <input
                  type="time"
                  aria-label={tr('Jam {0}', label.toLowerCase())}
                  value={p.time}
                  onChange={(e) => set({ ...p, time: e.target.value })}
                  className={cn(FIELD, 'w-28')}
                />
              </div>
            </fieldset>
          ))}
          {error ? (
            <p role="alert" className="text-label text-sev-serious">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {tr('Batal')}
            </Button>
            <Button size="sm" disabled={error != null} onClick={() => f && t && apply(f, t)}>
              {tr('Terapkan')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </fieldset>
  )
}

'use client'

import { TZDate } from '@date-fns/tz'
import { displayTimeZone, fmtDateTime, tzLabel } from '@fms/domain'
import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { cn } from '@/lib/utils'

type Range = { from: Date; to: Date }
type Parts = { date: string; time: string }

const pad = (n: number) => String(n).padStart(2, '0')

/** Instan -> tanggal + jam di zona tampilan (yang dilihat user). */
function toParts(at: Date): Parts {
  const l = new TZDate(at.getTime(), displayTimeZone())
  return {
    date: `${l.getFullYear()}-${pad(l.getMonth() + 1)}-${pad(l.getDate())}`,
    time: `${pad(l.getHours())}:${pad(l.getMinutes())}`,
  }
}

function fromParts(p: Parts): Date | null {
  const [y, mo, d] = p.date.split('-').map(Number)
  const [h, mi] = p.time.split(':').map(Number)
  if (!y || !mo || !d || h === undefined || mi === undefined || Number.isNaN(h + mi)) return null
  return new Date(new TZDate(y, mo - 1, d, h, mi, 0, displayTimeZone()).getTime())
}

const FIELD =
  'tabular h-9 rounded-control border border-line bg-surface-1 px-2.5 text-dense text-ink dark:scheme-dark light:scheme-light focus-visible:border-accent-line focus-visible:outline-none'

/** Pilih rentang tanggal + jam di popover. Nilai dibaca di zona tampilan, dikirim sebagai instan UTC. */
export function DateTimeRange({ value, onApply }: { value: Range | null; onApply: (r: Range) => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<Parts>({ date: '', time: '00:00' })
  const [to, setTo] = useState<Parts>({ date: '', time: '00:00' })
  const now = siteNow()
  const max = toParts(now).date
  const f = fromParts(from)
  const t = fromParts(to)
  const error = !f || !t ? tr('Isi tanggal dan jam') : t <= f ? tr('Jam akhir harus sesudah jam awal') : null

  const onOpen = (o: boolean) => {
    if (o) {
      // isi awal: rentang terpilih, atau hari ini 00.00 sampai sekarang
      const start = value?.from ?? fromParts({ date: max, time: '00:00' }) ?? now
      setFrom(toParts(start))
      setTo(toParts(value?.to ?? now))
    }
    setOpen(o)
  }

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-pressed={value != null}
          className={cn(
            'tabular inline-flex h-8 items-center gap-2 rounded-control border px-3 text-dense',
            value
              ? 'border-accent-line/60 bg-surface-3 text-ink'
              : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          <CalendarClock className="size-4 shrink-0" aria-hidden />
          {value ? tr('{0} sampai {1}', fmtDateTime(value.from), fmtDateTime(value.to)) : tr('Tanggal & jam')}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-4 p-4">
        <div className="flex items-baseline justify-between">
          <p className="text-ui font-semibold text-ink">{tr('Rentang waktu')}</p>
          <span className="text-label text-ink-3">{tzLabel()}</span>
        </div>
        {(
          [
            [tr('Dari'), from, setFrom],
            [tr('Sampai'), to, setTo],
          ] as const
        ).map(([label, p, set]) => (
          <fieldset key={label} className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-label text-ink-2">{label}</legend>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <input
                type="date"
                aria-label={tr('Tanggal')}
                value={p.date}
                max={max}
                onChange={(e) => set({ ...p, date: e.target.value })}
                className={FIELD}
              />
              <input
                type="time"
                aria-label={tr('Jam')}
                value={p.time}
                onChange={(e) => set({ ...p, time: e.target.value })}
                className={cn(FIELD, 'w-28')}
              />
            </div>
          </fieldset>
        ))}
        {error ? <p className="text-label text-sev-serious">{error}</p> : null}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            {tr('Batal')}
          </Button>
          <Button
            size="sm"
            disabled={error != null}
            onClick={() => {
              if (!f || !t) return
              onApply({ from: f, to: t })
              setOpen(false)
            }}
          >
            {tr('Terapkan')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

'use client'

import { fmtDate, fmtMonth, fmtWeekday, startOfSiteDate } from '@fms/domain'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { monthGrid, moveDay, plusMonths } from '@/lib/month-grid'
import { cn } from '@/lib/utils'

/** Pilih satu tanggal (`YYYY-MM-DD`) lewat kalender aplikasi. Panah, PageUp/PageDown, Enter, dan Esc jalan. */
export function DayPicker({
  value,
  today,
  onChange,
  className,
}: {
  value: string | null
  /** juga tanggal terakhir yang boleh dipilih */
  today: string
  onChange: (date: string) => void
  /** kelas tombol pembuka */
  className?: string
}) {
  const [open, setOpen] = useState(false)
  /** hari yang sedang disorot; bulan yang tampil ikut hari ini */
  const [cursor, setCursor] = useState(value ?? today)
  const cell = useRef<HTMLButtonElement>(null)
  const byKey = useRef(false)

  // fokus ikut sorotan cuma saat digerakkan keyboard, supaya klik tombol bulan tidak kehilangan fokus
  // biome-ignore lint/correctness/useExhaustiveDependencies: cursor cuma pemicu, sel dibaca lewat ref
  useEffect(() => {
    if (byKey.current) cell.current?.focus()
    byKey.current = false
  }, [cursor])

  const pick = (date: string) => {
    onChange(date)
    setOpen(false)
  }
  const month = cursor.slice(0, 7)
  const days = monthGrid(cursor)

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) setCursor(value ?? today)
        setOpen(o)
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-pressed={value !== null} className={className}>
          <CalendarDays className="size-4 shrink-0" aria-hidden />
          {value ? fmtDate(startOfSiteDate(value)) : tr('Pilih hari')}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-72 flex-col gap-3 border-line p-3"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          cell.current?.focus()
        }}
      >
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tr('Bulan sebelumnya')}
            onClick={() => setCursor(plusMonths(cursor, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <p className="text-ui font-semibold text-ink" aria-live="polite">
            {fmtMonth(startOfSiteDate(cursor))}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tr('Bulan berikutnya')}
            disabled={month >= today.slice(0, 7)}
            onClick={() => setCursor(moveDay(cursor, 'PageDown', today) ?? cursor)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {days.slice(0, 7).map((d) => (
            <span key={d} className="py-1 text-label text-ink-3" aria-hidden>
              {fmtWeekday(startOfSiteDate(d)).slice(0, 3)}
            </span>
          ))}
          {days.map((d) => (
            <button
              key={d}
              type="button"
              ref={d === cursor ? cell : undefined}
              tabIndex={d === cursor ? 0 : -1}
              disabled={d > today}
              aria-label={`${fmtWeekday(startOfSiteDate(d))} ${fmtDate(startOfSiteDate(d))}`}
              aria-pressed={d === value}
              aria-current={d === today ? 'date' : undefined}
              onClick={() => pick(d)}
              onKeyDown={(e) => {
                const to = moveDay(d, e.key, today)
                if (!to) return
                e.preventDefault()
                byKey.current = true
                setCursor(to)
              }}
              className={cn(
                'tabular h-8 rounded-control border border-transparent text-dense text-ink outline-none hover:bg-surface-3 focus-visible:border-accent-line disabled:pointer-events-none disabled:opacity-40',
                d.slice(0, 7) !== month && 'text-ink-3',
                d === today && 'border-line font-semibold',
                d === value && 'bg-accent font-semibold text-accent-ink hover:bg-accent/90',
              )}
            >
              {Number(d.slice(8))}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => pick(today)}>
          {tr('Hari ini')}
        </Button>
      </PopoverContent>
    </Popover>
  )
}

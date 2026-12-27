'use client'

import { fmtDate, fmtMonthYear, fmtWeekday, siteDate, startOfSiteDate } from '@fms/domain'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { clampDay, monthGrid, moveDay, plusMonths } from '@/lib/month-grid'
import { cn } from '@/lib/utils'

/**
 * Isian satu tanggal (`YYYY-MM-DD`, kosong = belum diisi) dengan kalender aplikasi.
 * Minggu mulai Senin. Panah, PageUp/PageDown, Enter, dan Esc jalan.
 */
export function DateField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  className,
}: {
  id?: string
  /** nama isian untuk pembaca layar; tanggalnya ditambahkan sendiri */
  label: string
  value: string
  onChange: (date: string) => void
  min?: string
  max?: string
  /** kelas tombol (tinggi, lebar) */
  className?: string
}) {
  const [open, setOpen] = useState(false)
  /** hari yang sedang disorot; bulan yang tampil ikut hari ini */
  const [cursor, setCursor] = useState('')
  const cell = useRef<HTMLButtonElement>(null)
  const byKey = useRef(false)

  // fokus ikut sorotan cuma saat digerakkan keyboard, supaya klik tombol bulan tidak kehilangan fokus
  // biome-ignore lint/correctness/useExhaustiveDependencies: cursor cuma pemicu, sel dibaca lewat ref
  useEffect(() => {
    if (byKey.current) cell.current?.focus()
    byKey.current = false
  }, [cursor])

  const text = value ? fmtDate(startOfSiteDate(value)) : tr('Pilih tanggal')
  return (
    // modal: tetap bisa dipakai di dalam Dialog, dan Esc cuma menutup kalender
    <Popover
      modal
      open={open}
      onOpenChange={(o) => {
        if (o) setCursor(clampDay(value || siteDate(siteNow()), min, max))
        setOpen(o)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          aria-label={`${label}: ${text}`}
          className={cn(
            'tabular flex h-9 w-full items-center gap-2 rounded-control border border-line bg-surface-2 px-3 text-left text-ui text-ink focus-visible:border-accent-line focus-visible:outline-2 focus-visible:outline-accent-line',
            className,
          )}
        >
          <span className={cn('min-w-0 flex-1 truncate', !value && 'text-ink-3')}>{text}</span>
          <CalendarDays className="size-4 shrink-0 text-ink-3" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-72 border-line p-3"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          cell.current?.focus()
        }}
      >
        {cursor ? (
          <Month
            cursor={cursor}
            value={value}
            min={min}
            max={max}
            cellRef={cell}
            onMove={(d, key) => {
              byKey.current = key
              setCursor(d)
            }}
            onPick={(d) => {
              onChange(d)
              setOpen(false)
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

function Month({
  cursor,
  value,
  min,
  max,
  cellRef,
  onMove,
  onPick,
}: {
  cursor: string
  value: string
  min?: string
  max?: string
  cellRef: React.RefObject<HTMLButtonElement | null>
  onMove: (date: string, byKey: boolean) => void
  onPick: (date: string) => void
}) {
  const today = siteDate(siteNow())
  const month = cursor.slice(0, 7)
  const days = monthGrid(cursor)
  const out = (d: string) => clampDay(d, min, max) !== d
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr('Bulan sebelumnya')}
          disabled={min !== undefined && month <= min.slice(0, 7)}
          onClick={() => onMove(clampDay(plusMonths(cursor, -1), min, max), false)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <p className="text-ui font-semibold text-ink" aria-live="polite">
          {fmtMonthYear(startOfSiteDate(cursor))}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr('Bulan berikutnya')}
          disabled={max !== undefined && month >= max.slice(0, 7)}
          onClick={() => onMove(clampDay(plusMonths(cursor, 1), min, max), false)}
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
            ref={d === cursor ? cellRef : undefined}
            tabIndex={d === cursor ? 0 : -1}
            disabled={out(d)}
            aria-label={`${fmtWeekday(startOfSiteDate(d))} ${fmtDate(startOfSiteDate(d))}`}
            aria-pressed={d === value}
            aria-current={d === today ? 'date' : undefined}
            onClick={() => onPick(d)}
            onKeyDown={(e) => {
              const to = moveDay(d, e.key, min, max)
              if (!to) return
              e.preventDefault()
              onMove(to, true)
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
      <Button type="button" variant="outline" size="sm" disabled={out(today)} onClick={() => onPick(today)}>
        {tr('Hari ini')}
      </Button>
    </div>
  )
}

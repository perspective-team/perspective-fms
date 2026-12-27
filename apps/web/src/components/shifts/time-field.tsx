'use client'

import { fmtClock } from '@fms/domain'
import { CircleAlert, Clock } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { LabelText } from '@/components/ui/label'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { CLOCK_OPTIONS, normalizeClock } from './time'

/**
 * Input jam `HH:MM`: ketik bebas (`7`, `730`, `7.30`, dinormalisasi saat blur) atau pilih dari daftar
 * tiap 15 menit. `compact` = labelnya cuma untuk pembaca layar, untuk filter yang sempit. Error di bawah input (`aria-describedby`), selain itu hint.
 */
export function TimeField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  onBlur,
  required,
  compact,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  error?: string | null
  hint?: string | null
  onBlur?: () => void
  required?: boolean
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const normalized = normalizeClock(value)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const msgId = `${id}-msg`
  const message = error ?? hint ?? null

  // buka daftar: nilai sekarang (atau 15 menit terdekat) aktif dan di tengah
  useEffect(() => {
    if (!open) return
    const i = normalized ? CLOCK_OPTIONS.findIndex((o) => o >= normalized) : 24
    const idx = i < 0 ? CLOCK_OPTIONS.length - 1 : i
    setActive(idx)
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${idx}"]`)
      el?.scrollIntoView({ block: 'center' })
      listRef.current?.focus()
    })
  }, [open, normalized])

  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }

  const onListKey = (e: KeyboardEvent) => {
    const move = (n: number) => {
      e.preventDefault()
      const next = Math.min(CLOCK_OPTIONS.length - 1, Math.max(0, active + n))
      setActive(next)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (e.key === 'PageDown') move(4)
    else if (e.key === 'PageUp') move(-4)
    else if (e.key === 'Home') move(-CLOCK_OPTIONS.length)
    else if (e.key === 'End') move(CLOCK_OPTIONS.length)
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const v = CLOCK_OPTIONS[active]
      if (v) pick(v)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={cn('text-label font-medium text-ink-2', compact && 'sr-only')}>
        <LabelText required={required}>{label}</LabelText>
      </label>
      {/* modal: daftar tetap bisa di-scroll di dalam Dialog */}
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div
            className={cn(
              'flex items-stretch rounded-control border bg-surface-2 transition-colors',
              'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-line',
              compact ? 'h-9' : 'h-10',
              error ? 'border-st-breakdown' : 'border-line focus-within:border-accent-line',
            )}
          >
            <input
              id={id}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="06:00"
              maxLength={5}
              value={value}
              aria-invalid={error ? true : undefined}
              aria-required={required}
              aria-describedby={message ? msgId : undefined}
              onChange={(e) => onChange(e.target.value)}
              onBlur={() => {
                const n = normalizeClock(value)
                if (n && n !== value) onChange(n)
                onBlur?.()
              }}
              className={cn(
                'min-w-0 flex-1 bg-transparent px-3 tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-ink-3',
                compact ? 'text-dense' : 'text-section font-medium',
              )}
            />
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={tr('Pilih jam')}
                className={cn(
                  'flex shrink-0 items-center justify-center border-l border-line text-ink-2 outline-none hover:bg-surface-3 hover:text-ink focus-visible:bg-surface-3 focus-visible:text-ink',
                  compact ? 'w-9' : 'w-10',
                )}
              >
                <Clock className="size-4" aria-hidden />
              </button>
            </PopoverTrigger>
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-40 rounded-control border-line p-1 shadow-float"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div
            ref={listRef}
            role="listbox"
            tabIndex={-1}
            aria-label={label}
            aria-activedescendant={`${id}-opt-${active}`}
            onKeyDown={onListKey}
            className="max-h-64 overflow-y-auto outline-none"
          >
            {CLOCK_OPTIONS.map((o, i) => {
              const selected = o === normalized
              return (
                <div
                  key={o}
                  id={`${id}-opt-${i}`}
                  data-index={i}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  onKeyDown={onListKey}
                  className={cn(
                    'flex h-8 cursor-pointer items-center justify-between rounded-sign px-2.5 text-dense tabular-nums text-ink-2',
                    i === active && 'bg-surface-3 text-ink',
                    selected && 'font-semibold text-ink',
                  )}
                >
                  {fmtClock(o)}
                  {selected ? <span aria-hidden className="size-1.5 rounded-full bg-accent" /> : null}
                </div>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
      {message ? (
        <p
          id={msgId}
          className={cn('flex items-start gap-1.5 text-dense', error ? 'text-st-breakdown' : 'text-ink-3')}
        >
          {error ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : null}
          {message}
        </p>
      ) : null}
    </div>
  )
}

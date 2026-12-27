'use client'

import { Check, ChevronDown, Search } from 'lucide-react'
import { type ReactNode, useId, useMemo, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type SearchOption<V extends string> = { value: V; label: string; icon?: ReactNode }

/**
 * Pilihan dengan kolom cari di atas daftar. Pengganti `<select>` saat opsi banyak atau perlu ikon.
 * Panah atas/bawah pindah, Enter pilih, Esc tutup.
 */
export function SearchSelect<V extends string>({
  value,
  options,
  onChange,
  id,
  className,
  disabled,
  placeholder,
  'aria-label': ariaLabel,
  'aria-required': ariaRequired,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedby,
}: {
  value: V
  options: SearchOption<V>[]
  onChange: (v: V) => void
  id?: string
  className?: string
  disabled?: boolean
  /** Teks saat belum ada yang dipilih. */
  placeholder?: string
  'aria-label'?: string
  'aria-required'?: boolean
  /** isian salah: tepi merah dan dibacakan pembaca layar */
  'aria-invalid'?: boolean
  /** id teks petunjuk/error di bawah isian */
  'aria-describedby'?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const current = options.find((o) => o.value === value)
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? options.filter((o) => o.label.toLowerCase().includes(s)) : options
  }, [options, q])

  const pick = (v: V) => {
    onChange(v)
    setOpen(false)
  }
  const onOpenChange = (o: boolean) => {
    setOpen(o)
    if (o) {
      setQ('')
      setActive(
        Math.max(
          0,
          options.findIndex((x) => x.value === value),
        ),
      )
    }
  }

  return (
    // modal: daftar tetap bisa di-scroll walau dibuka di dalam Dialog (kunci scroll Dialog tidak menahannya)
    <Popover modal open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={ariaLabel}
          aria-required={ariaRequired}
          aria-invalid={ariaInvalid || undefined}
          aria-describedby={ariaDescribedby}
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-control border border-line bg-surface-2 px-2 text-left text-ui text-ink focus-visible:outline-2 focus-visible:outline-accent-line disabled:opacity-50 aria-invalid:border-st-breakdown',
            className,
          )}
        >
          {current?.icon}
          <span className={cn('min-w-0 flex-1 truncate', !current && 'font-light text-ink-3')}>
            {current?.label ?? placeholder}
          </span>
          <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-56 border-line p-0">
        <div className="relative border-b border-line-subtle">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-ink-3" aria-hidden />
          <input
            // biome-ignore lint/a11y/noAutofocus: kolom cari langsung siap diketik saat daftar dibuka
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((i) => Math.min(shown.length - 1, i + 1))
              else if (e.key === 'ArrowUp') setActive((i) => Math.max(0, i - 1))
              else if (e.key === 'Enter') {
                const o = shown[active]
                if (o) pick(o.value)
              } else return
              e.preventDefault()
            }}
            placeholder={tr('Cari')}
            aria-label={tr('Cari')}
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${shown[active].value}` : undefined}
            className="h-9 w-full bg-transparent pr-2 pl-8 text-ui text-ink outline-none placeholder:text-ink-3"
          />
        </div>
        <div id={listId} role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto py-1">
          {shown.length === 0 ? (
            <p className="px-3 py-2 text-dense text-ink-3">{tr('Tidak ada yang cocok')}</p>
          ) : (
            shown.map((o, i) => (
              <div
                key={o.value}
                id={`${listId}-${o.value}`}
                role="option"
                aria-selected={o.value === value}
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o.value)}
                onKeyDown={(e) => e.key === 'Enter' && pick(o.value)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 px-2 py-1.5 text-ui text-ink',
                  i === active && 'bg-surface-3',
                )}
              >
                {o.icon}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.value === value ? (
                  <Check className="size-4 shrink-0 text-accent-text" aria-hidden />
                ) : null}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

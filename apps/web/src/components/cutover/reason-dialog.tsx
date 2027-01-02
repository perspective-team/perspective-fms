'use client'

import { type ReactNode, useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LabelText } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export const INPUT =
  'h-9 w-full rounded-control border border-line bg-surface-1 px-2 text-ui text-ink placeholder:font-normal placeholder:text-ink-3 focus-visible:border-accent-line focus-visible:outline-none'

/** Satu isian berlabel di dalam `ReasonDialog`. */
export function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string
  required?: boolean
  hint?: string | null
  children: ReactNode
}) {
  return (
    <div className="grid gap-1.5 text-dense text-ink-2">
      <LabelText required={required}>{label}</LabelText>
      {children}
      {hint ? <p className="text-label text-ink-3">{hint}</p> : null}
    </div>
  )
}

/**
 * Dialog perubahan data dari control room: isian (`children`), alasan (opsional, kecuali `reasonRequired`), lalu simpan. Gagal = dialog tetap
 * terbuka dengan isiannya. Pasang hanya selama terbuka, jadi isian selalu mulai dari nilai terbaru.
 */
export function ReasonDialog({
  title,
  description,
  submitLabel,
  valid = true,
  reasonLabel,
  reasonRequired,
  destructive,
  onSubmit,
  onClose,
  children,
}: {
  title: string
  description?: string
  submitLabel: string
  valid?: boolean
  reasonLabel?: string
  /** alasan wajib, minimal 3 huruf */
  reasonRequired?: boolean
  destructive?: boolean
  /** pesan sukses untuk toast */
  onSubmit: (reason: string) => Promise<string>
  onClose: () => void
  children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const label = reasonLabel ?? tr('Alasan perubahan (opsional)')
  const ready = valid && !busy && (!reasonRequired || reason.trim().length >= 3)

  const submit = async () => {
    if (!ready) return
    setBusy(true)
    try {
      toast.success(await onSubmit(reason.trim()))
      onClose()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Belum tersimpan. Periksa koneksi lalu coba lagi.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            // dialog lain di dalam pohon React ini tidak ikut terkirim
            e.stopPropagation()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className={cn(!description && 'sr-only')}>
              {description ?? title}
            </DialogDescription>
          </DialogHeader>
          {children}
          <Field label={label} required={reasonRequired}>
            <input
              id={id}
              aria-label={label}
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tr('Contoh: dicek lewat radio')}
              className={INPUT}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {tr('Batal')}
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={!ready}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Isian angka dengan aturan ketik HM: tanpa titik ribuan, desimal pakai koma. */
export function NumberInput({
  value,
  onChange,
  label,
  unit,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  unit?: string
}) {
  return (
    <div className="relative">
      <input
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(INPUT, 'tabular', unit && 'pr-14')}
      />
      {unit ? (
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-dense text-ink-3">
          {unit}
        </span>
      ) : null}
    </div>
  )
}

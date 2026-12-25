'use client'

import { Loader2, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type ConfirmOptions = {
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** merah + ikon peringatan: hapus, ganti data */
  destructive?: boolean
  /**
   * Aksi yang ditunggu sambil tombol memuat. Gagal (throw) = dialog tetap terbuka supaya bisa dicoba lagi;
   * pesan error ditampilkan pemanggil (mis. onError mutation).
   */
  onConfirm?: () => unknown
}

type Request = { o: ConfirmOptions; resolve: (ok: boolean) => void }
let push: ((r: Request) => void) | null = null

/**
 * Pengganti window.confirm yang ikut tema aplikasi. `true` kalau dikonfirmasi (dan onConfirm berhasil).
 * Butuh `<ConfirmHost />` terpasang sekali di layout.
 */
export function confirm(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (push) push({ o, resolve })
    else resolve(false)
  })
}

/** Tombol pembuka popover atau menu tempat `el` berada: isinya sudah tidak ada saat konfirmasi ditutup. */
function popupTrigger(el: Element | null) {
  const popup = el?.closest('[data-radix-popper-content-wrapper]')
  if (!popup) return null
  return [...document.querySelectorAll('[aria-expanded="true"][aria-controls]')].find((t) =>
    popup.querySelector(`[id="${CSS.escape(t.getAttribute('aria-controls') ?? '')}"]`),
  )
}

export function ConfirmHost() {
  // req tetap disimpan setelah tutup supaya teks tidak hilang selama animasi keluar
  const [req, setReq] = useState<Request | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // dibuka tanpa DialogTrigger, jadi fokus dikembalikan sendiri ke tombol yang membukanya
  const opener = useRef<Element | null>(null)

  useEffect(() => {
    push = (r) => {
      opener.current = popupTrigger(document.activeElement) ?? document.activeElement
      setReq((prev) => {
        prev?.resolve(false)
        return r
      })
      setOpen(true)
    }
    return () => {
      push = null
    }
  }, [])

  const close = (ok: boolean) => {
    req?.resolve(ok)
    setOpen(false)
  }
  const run = async () => {
    if (!req) return
    if (!req.o.onConfirm) return close(true)
    setBusy(true)
    try {
      await req.o.onConfirm()
      close(true)
    } catch {
      // tetap terbuka, error sudah diberitahu pemanggil
    } finally {
      setBusy(false)
    }
  }

  const o = req?.o
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && close(false)}>
      <DialogContent
        role="alertdialog"
        className="gap-5 border-line bg-surface-2 sm:max-w-md"
        showCloseButton={false}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (opener.current instanceof HTMLElement) opener.current.focus()
        }}
      >
        <div className="flex gap-3">
          {o?.destructive ? (
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-st-breakdown/15 text-st-breakdown"
            >
              <TriangleAlert className="size-5" />
            </span>
          ) : null}
          <DialogHeader className="min-w-0 gap-1.5 text-left">
            <DialogTitle className="text-section font-semibold text-ink">{o?.title}</DialogTitle>
            <DialogDescription className={cn('text-ui text-ink-2', !o?.message && 'sr-only')}>
              {o?.message ?? o?.title}
            </DialogDescription>
          </DialogHeader>
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => close(false)}>
            {o?.cancelLabel ?? tr('Batal')}
          </Button>
          <Button
            variant={o?.destructive ? 'destructive' : 'default'}
            disabled={busy}
            aria-busy={busy}
            onClick={() => void run()}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {o?.confirmLabel ?? tr('Ya, lanjut')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

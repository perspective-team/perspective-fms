'use client'

import type { UserAdminRow } from '@fms/shared'
import { Check, Copy } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { tr } from '@/lib/i18n'

export type IssuedPassword = { user: UserAdminRow; password: string }

export function TempPasswordDialog({
  issued,
  onClose,
}: {
  issued: IssuedPassword | null
  onClose: () => void
}) {
  return (
    <Dialog open={issued !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="border-line bg-surface-2 sm:max-w-md"
        showCloseButton={false}
        // dibuka dari panel (reset) atau dari Tambah pengguna
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const from =
            document.getElementById('user-reset-password') ?? document.getElementById('user-create')
          from?.focus()
        }}
        // salah klik di luar atau Esc tidak boleh menghilangkan password yang belum disalin
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        {issued ? <Issued {...issued} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Issued({ user, password, onClose }: IssuedPassword & { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<boolean | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      // alamat http di jaringan lokal: browser tidak memberi `navigator.clipboard`
      input.current?.select()
      setCopied(document.execCommand('copy'))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">{tr('Password sementara')}</DialogTitle>
        <DialogDescription className="text-ui wrap-anywhere text-ink-2">
          {tr('Untuk {0}, username {1}. Wajib diganti saat masuk pertama kali.', user.fullName, user.id)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input
          ref={input}
          readOnly
          value={password}
          aria-label={tr('Password sementara')}
          className="font-mono"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? tr('Tersalin') : tr('Salin')}
        </Button>
      </div>
      <p className="text-ui text-ink">{tr('Password ini tidak bisa dilihat lagi setelah ditutup.')}</p>
      <p role="status" className="text-dense text-ink-2 empty:hidden">
        {copied === false ? tr('Belum tersalin. Pilih teksnya lalu salin manual.') : null}
      </p>
      <DialogFooter>
        <Button onClick={onClose}>{tr('Tutup')}</Button>
      </DialogFooter>
    </>
  )
}

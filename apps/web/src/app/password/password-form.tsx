'use client'

import { passwordProblem } from '@fms/domain'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useMounted } from '@/lib/use-mounted'

/** Alasan isian belum bisa dikirim, supaya salah ketik tidak menghabiskan jatah percobaan. */
function inputProblem(current: string, next: string, repeat: string): string | null {
  if (!current) return tr('Password wajib diisi')
  const problem = passwordProblem(next)
  if (problem) return tr('Password baru {0}.', tr(problem))
  if (next !== repeat) return tr('Password baru dan ulangannya tidak sama. Ketik ulang.')
  return null
}

export function PasswordForm({ username }: { username: string }) {
  const [error, setError] = useState<string | null>(null)
  // sebelum JavaScript siap, browser mengirim form sendiri: tombol mati dan POST menjaga password tidak masuk alamat
  const mounted = useMounted()
  const [busy, setBusy] = useState(false)

  async function submit(currentPassword: string, newPassword: string, repeat: string) {
    const problem = inputProblem(currentPassword, newPassword, repeat)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      const res = await api<{ redirectTo: string }>('/api/auth/password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      })
      window.location.assign(res.redirectTo)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tr('Password belum tersimpan. Coba lagi.'))
      setBusy(false)
    }
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => null)
    window.location.assign('/login')
  }

  return (
    <form
      method="post"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        const value = (name: string) => String(fd.get(name) ?? '')
        void submit(value('current'), value('next'), value('repeat'))
      }}
    >
      {/* untuk pengelola password di browser: password baru disimpan di akun yang benar */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="current" required>
          {tr('Password sementara')}
        </Label>
        <Input
          id="current"
          placeholder={tr('Masukkan password dari admin')}
          name="current"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="next" required>
          {tr('Password baru')}
        </Label>
        <Input
          id="next"
          placeholder={tr('Buat password baru')}
          name="next"
          type="password"
          autoComplete="new-password"
          aria-describedby="next-hint"
          required
        />
        <p id="next-hint" className="text-label text-ink-3">
          {tr('Minimal 12 karakter.')}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="repeat" required>
          {tr('Ulangi password baru')}
        </Label>
        <Input
          id="repeat"
          placeholder={tr('Ketik sekali lagi')}
          name="repeat"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-control border border-st-breakdown/40 bg-st-breakdown/10 px-3 py-2 text-ui text-ink"
        >
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={!mounted || busy}>
        {busy ? tr('Menyimpan') : tr('Simpan password')}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => void logout()}>
        {tr('Keluar')}
      </Button>
    </form>
  )
}

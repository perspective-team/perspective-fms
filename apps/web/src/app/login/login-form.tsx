'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useMounted } from '@/lib/use-mounted'

type QuickUser = { id: string; fullName: string; title: string | null }
type LoginResult = { redirectTo: string }

export function LoginForm({
  next,
  quickUsers,
  demoPassword,
}: {
  next: string | undefined
  quickUsers: QuickUser[]
  demoPassword: string | null
}) {
  const [error, setError] = useState<string | null>(null)
  // sebelum JavaScript siap, browser mengirim form sendiri: tombol mati dan POST menjaga password tidak masuk alamat
  const mounted = useMounted()
  const [busyUser, setBusyUser] = useState<string | null>(null)

  async function submit(username: string, password: string) {
    setError(null)
    try {
      const res = await api<LoginResult>('/api/auth/login', {
        method: 'POST',
        json: { username, password, next },
      })
      // muat ulang penuh: data user sebelumnya tidak tertinggal di memori
      window.location.assign(res.redirectTo)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tr('Gagal masuk. Coba lagi.'))
      setBusyUser(null)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <form
        method="post"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          setBusyUser('form')
          void submit(String(fd.get('username') ?? ''), String(fd.get('password') ?? ''))
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="username" required>
            Username
          </Label>
          <Input
            id="username"
            placeholder={tr('Masukkan username')}
            name="username"
            autoComplete="username"
            required
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password" required>
            Password
          </Label>
          <Input
            id="password"
            placeholder={tr('Masukkan password')}
            name="password"
            type="password"
            autoComplete="current-password"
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
        <Button type="submit" size="lg" disabled={!mounted || busyUser !== null}>
          {busyUser === 'form' ? tr('Memeriksa...') : tr('Masuk')}
        </Button>
      </form>

      {quickUsers.length > 0 && demoPassword ? (
        <section aria-labelledby="quick-login" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="quick-login" className="text-section font-semibold text-ink">
              {tr('Masuk cepat')}
            </h2>
            <span className="text-label text-ink-3">{tr('Akun demo, password {0}', demoPassword)}</span>
          </div>
          <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line">
            {quickUsers.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  disabled={busyUser !== null}
                  onClick={() => {
                    setBusyUser(u.id)
                    void submit(u.id, demoPassword)
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 disabled:opacity-60"
                >
                  <span className="flex flex-col">
                    <span className="text-ui font-medium text-ink">{u.fullName}</span>
                    <span className="text-label text-ink-2">{u.title}</span>
                  </span>
                  <span className="stretch-dense text-label text-ink-3">
                    {busyUser === u.id ? tr('Masuk...') : u.id}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

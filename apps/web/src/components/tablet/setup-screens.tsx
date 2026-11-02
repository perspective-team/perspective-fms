'use client'

import { useQuery } from '@tanstack/react-query'
import { Check, Delete, X } from 'lucide-react'
import { useState } from 'react'
import { Wordmark } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { unlock } from '@/lib/sound'
import { cn } from '@/lib/utils'

/** Langkah 1: pasangkan tablet ke unit (disimpan di perangkat). */
export function PairScreen({ onPair }: { onPair: (unitId: string) => void }) {
  const units = useQuery({
    queryKey: ['tablet-units'],
    queryFn: () =>
      api<{ id: string; cls: string; model: string; fleetId: string | null }[]>('/api/tablet/units'),
  })
  return (
    <main className="flex min-h-dvh flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
      <Wordmark />
      <div className="flex flex-col gap-1">
        <LanguageSwitch className="self-end" itemClassName="min-h-16 min-w-20 text-section" />
        <h1 className="text-title font-semibold text-ink">{tr('Pasang tablet ke unit')}</h1>
        <p className="text-section text-ink-2">
          {tr('Pilih unit tempat tablet ini dipasang. Pilihan tersimpan di tablet.')}
        </p>
      </div>
      {units.isPending ? (
        <Skeleton className="h-64" />
      ) : units.isError ? (
        <ErrorState message={units.error.message} onRetry={() => void units.refetch()} />
      ) : (
        <ul className="grid grid-cols-4 gap-3 max-md:grid-cols-2 lg:grid-cols-6">
          {units.data.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onPair(u.id)}
                className="flex h-20 w-full flex-col items-start justify-center rounded-control border border-line bg-surface-1 px-4 text-left hover:bg-surface-2 active:bg-surface-3 max-md:px-3"
              >
                <span className="stretch-condensed text-kpi font-semibold text-ink">{u.id}</span>
                <span className="text-dense text-ink-2">
                  {u.model}
                  {u.fleetId ? `, ${u.fleetId}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

type Roster = {
  shiftName: string
  crew: string
  operators: { id: string; name: string; isRoster: boolean }[]
}

/** Langkah 2: operator pilih nama dari roster crew yang sedang shift, lalu PIN. */
export function LoginScreen({
  unitId,
  onLogin,
  onUnpair,
}: {
  unitId: string
  onLogin: () => void
  onUnpair: () => void
}) {
  const roster = useQuery({
    queryKey: ['tablet-roster', unitId],
    queryFn: () => api<Roster>(`/api/tablet/roster?unit=${unitId}`),
  })
  const [opId, setOpId] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(p = pin) {
    if (!opId || p.length < 4) return
    setBusy(true)
    setError(null)
    void unlock() // klik login = interaksi pertama, aktifkan suara peringatan
    try {
      await api('/api/tablet/login', { method: 'POST', json: { unitId, operatorId: opId, pin: p } })
      onLogin()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr('Gagal masuk. Coba lagi.'))
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const press = (d: string) => {
    if (busy) return
    const next = (pin + d).slice(0, 6)
    setPin(next)
    if (next.length === 4) void submit(next)
  }

  return (
    <main className="grid min-h-dvh grid-cols-[1fr_420px] max-md:grid-cols-1">
      <section className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex items-center justify-between">
          <Wordmark />
          <button
            type="button"
            onClick={onUnpair}
            className="text-dense text-ink-2 underline-offset-4 hover:underline"
          >
            {tr('Ganti unit')}
          </button>
        </div>
        <div className="flex flex-col gap-1">
          <p className="stretch-condensed text-hero font-semibold text-ink">{unitId}</p>
          <h1 className="text-title font-semibold text-ink">{tr('Siapa yang mengoperasikan unit ini?')}</h1>
          {roster.data ? (
            <p className="text-section text-ink-2">
              {roster.data.shiftName}, crew {roster.data.crew}
            </p>
          ) : null}
        </div>
        {roster.isPending ? (
          <Skeleton className="h-48" />
        ) : roster.isError ? (
          <ErrorState message={roster.error.message} onRetry={() => void roster.refetch()} />
        ) : (
          <ul className="grid grid-cols-2 gap-3">
            {roster.data.operators.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  aria-pressed={opId === o.id}
                  onClick={() => {
                    setOpId(o.id)
                    setPin('')
                    setError(null)
                  }}
                  className={cn(
                    'flex h-20 w-full flex-col items-start justify-center rounded-control border px-5 text-left max-md:px-3',
                    opId === o.id
                      ? 'border-accent bg-surface-3'
                      : 'border-line bg-surface-1 hover:bg-surface-2',
                  )}
                >
                  <span className="text-section font-semibold text-ink">{o.name}</span>
                  <span className="text-dense text-ink-2">
                    {o.isRoster ? tr('Operator unit ini') : tr('Operator cadangan')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="PIN"
        className="flex flex-col justify-center gap-5 border-l border-line bg-surface-1 p-8 max-md:justify-start max-md:border-t max-md:border-l-0 max-md:p-4"
      >
        <p className="text-section font-semibold text-ink">
          {opId ? tr('Masukkan PIN') : tr('Pilih nama dulu')}
        </p>
        <div className="flex gap-3" aria-live="polite">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={cn(
                'size-5 rounded-full border-2',
                i < pin.length ? 'border-accent bg-accent' : 'border-line',
              )}
            />
          ))}
        </div>
        {error ? (
          <p className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={!opId || busy}
              onClick={() => press(d)}
              className="h-16 rounded-control border border-line bg-surface-2 text-kpi font-semibold text-ink active:bg-surface-3 disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            aria-label={tr('Hapus semua')}
            disabled={!opId}
            onClick={() => setPin('')}
            className="flex h-16 items-center justify-center rounded-control border border-line text-ink-2 disabled:opacity-40"
          >
            <X className="size-6" />
          </button>
          <button
            type="button"
            disabled={!opId || busy}
            onClick={() => press('0')}
            className="h-16 rounded-control border border-line bg-surface-2 text-kpi font-semibold text-ink active:bg-surface-3 disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            aria-label={tr('Hapus satu angka')}
            disabled={!opId}
            onClick={() => setPin(pin.slice(0, -1))}
            className="flex h-16 items-center justify-center rounded-control border border-line text-ink-2 disabled:opacity-40"
          >
            <Delete className="size-6" />
          </button>
        </div>
        <p className="text-label text-ink-3">{tr('PIN demo: 1234')}</p>
      </section>
    </main>
  )
}

const P2H: { key: string; label: string }[] = localized(
  localized(
    localized([
      { key: 'ban', label: 'Ban & baut roda' },
      { key: 'rem', label: 'Rem & rem parkir' },
      { key: 'lampu', label: 'Lampu & rotary' },
      { key: 'oli', label: 'Oli & kebocoran' },
      { key: 'apar', label: 'APAR' },
      { key: 'sabuk', label: 'Sabuk pengaman' },
      { key: 'klakson', label: 'Klakson & alarm mundur' },
      { key: 'kaca', label: 'Kaca & spion' },
    ]),
  ),
)

/** Langkah 3: P2H ringkas, semua dicentang lalu "Mulai kerja". */
export function P2hScreen({ unitId, onDone }: { unitId: string; onDone: () => void }) {
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const all = P2H.every((i) => checked[i.key])
  return (
    <main className="flex min-h-dvh flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-ink">P2H {unitId}</h1>
        <p className="text-section text-ink-2">
          {tr('Cek unit sebelum jalan. Centang semua yang sudah aman.')}
        </p>
      </div>
      <ul className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
        {P2H.map((i) => (
          <li key={i.key}>
            <button
              type="button"
              aria-pressed={!!checked[i.key]}
              onClick={() => setChecked((c) => ({ ...c, [i.key]: !c[i.key] }))}
              className={cn(
                'flex h-16 w-full items-center gap-4 rounded-control border px-5 text-left text-section',
                checked[i.key]
                  ? 'border-st-operating bg-st-operating/10 text-ink'
                  : 'border-line bg-surface-1 text-ink',
              )}
            >
              <span
                className={cn(
                  'flex size-8 items-center justify-center rounded-control border-2',
                  checked[i.key] ? 'border-st-operating bg-st-operating text-bg' : 'border-line',
                )}
              >
                {checked[i.key] ? <Check className="size-5" /> : null}
              </span>
              {i.label}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="text-ui text-st-breakdown">{error}</p> : null}
      <div className="mt-auto flex gap-3">
        <Button
          variant="secondary"
          size="touch"
          onClick={() => setChecked(Object.fromEntries(P2H.map((i) => [i.key, true])))}
        >
          {tr('Semua aman')}
        </Button>
        <Button
          size="touch"
          className="flex-1"
          disabled={!all || busy}
          onClick={async () => {
            setBusy(true)
            try {
              await api('/api/tablet/p2h', { method: 'POST', json: { items: checked } })
              onDone()
            } catch (e) {
              setError(e instanceof ApiError ? e.message : tr('P2H gagal disimpan, coba lagi'))
            } finally {
              setBusy(false)
            }
          }}
        >
          {tr('Mulai kerja')}
        </Button>
      </div>
    </main>
  )
}

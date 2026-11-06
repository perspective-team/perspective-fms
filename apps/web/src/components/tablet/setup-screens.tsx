'use client'

import { fmtHmInput, parseHm } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { Check, Delete, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Wordmark } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { P2H_ITEM_KEYS, P2H_SECTIONS } from '@/lib/p2h'
import { unlock } from '@/lib/sound'
import { cn } from '@/lib/utils'

/** Tanda wajib diisi: bintang merah, dibacakan "wajib" oleh pembaca layar. */
function Required() {
  return (
    <span className="ml-0.5 text-st-breakdown">
      <span aria-hidden>*</span>
      <span className="sr-only"> {tr('wajib')}</span>
    </span>
  )
}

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

const P2H = localized(P2H_SECTIONS)
const P2H_TOTAL = P2H_ITEM_KEYS.length

/** HM diketik dengan satu standar: desimal koma. Titik otomatis jadi koma, huruf dibuang. */
function normalizeHmText(s: string): string {
  return s.replace(/\./g, ',').replace(/[^\d,]/g, '')
}

/**
 * Langkah 3: P2H (A di luar kabin, B di dalam kabin) dan HM awal, lalu "Mulai kerja".
 * Tiap poin dijawab aman (centang) atau tidak aman (X). Poin X wajib diberi alasan.
 * Ada poin X: tidak bisa mulai kerja, P2H tetap dikirim dan server melaporkan unit breakdown.
 */
export function P2hScreen({
  unitId,
  lastHm,
  onDone,
}: {
  unitId: string
  lastHm: number | null
  /** `breakdown`: ada poin X, unit sudah dilaporkan breakdown */
  onDone: (r: { breakdown: boolean }) => void | Promise<void>
}) {
  const [answers, setAnswers] = useState<Record<string, boolean>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  // HM awal terisi otomatis dengan HM terakhir unit, operator cukup mengganti kalau HM meter berbeda
  const [hmText, setHmText] = useState(() => (lastHm != null ? fmtHmInput(lastHm) : ''))
  const [hmTouched, setHmTouched] = useState(false)
  useEffect(() => {
    if (!hmTouched && lastHm != null) setHmText(fmtHmInput(lastHm))
  }, [lastHm, hmTouched])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unanswered = P2H_ITEM_KEYS.filter((k) => answers[k] === undefined).length
  const xKeys = P2H_ITEM_KEYS.filter((k) => answers[k] === false)
  const noReason = xKeys.filter((k) => !reasons[k]?.trim()).length
  const hm = parseHm(hmText)
  const hmInvalid = hmText.trim() !== '' && hm === null
  // dicek live saat mengetik, server tetap menolak juga
  const hmTooLow = hm !== null && lastHm != null && hm < lastHm
  const hmBad = hmInvalid || hmTooLow
  const ready = unanswered === 0 && noReason === 0 && hm !== null && !hmTooLow

  const answer = (key: string, v: boolean) =>
    setAnswers((a) => {
      const next = { ...a }
      // tekan tombol yang sama lagi = batal pilih
      if (a[key] === v) delete next[key]
      else next[key] = v
      return next
    })

  async function submit() {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const sentReasons = Object.fromEntries(xKeys.map((k) => [k, reasons[k]?.trim() ?? '']))
      const r = await api<{ ok: boolean; breakdownId: number | null }>('/api/tablet/p2h', {
        method: 'POST',
        json: { items: answers, reasons: sentReasons, hm },
      })
      await onDone({ breakdown: !r.ok })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr('P2H gagal disimpan, coba lagi'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <div className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-ink">P2H {unitId}</h1>
          <p className="text-section text-ink-2">
            {tr(
              'Cek unit sebelum jalan. Pilih centang kalau aman, X kalau tidak aman dan tulis alasannya. Lalu isi HM awal.',
            )}
          </p>
        </div>

        {P2H.map((s) => {
          const n = s.items.filter((i) => answers[i.key] !== undefined).length
          return (
            <section key={s.key} aria-labelledby={`p2h-${s.key}`} className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={`p2h-${s.key}`} className="text-section font-semibold text-ink">
                  {s.key}. {s.title}
                  <Required />
                  <span className="ml-2 font-normal text-ink-2">{s.hint}</span>
                </h2>
                <span className="tabular text-section text-ink-2">
                  {n}/{s.items.length}
                </span>
              </div>
              {/* items-start: kartu tetangga poin X (yang memanjang karena kolom alasan) tidak ikut melar */}
              <ul className="grid grid-cols-2 items-start gap-3 max-md:grid-cols-1">
                {s.items.map((i) => {
                  const v = answers[i.key]
                  const reasonMissing = v === false && !reasons[i.key]?.trim()
                  return (
                    <li
                      key={i.key}
                      className={cn(
                        'flex flex-col gap-3 rounded-control border px-5 py-3 max-md:px-3',
                        v === true
                          ? 'border-st-operating bg-st-operating/10'
                          : v === false
                            ? 'border-st-breakdown bg-st-breakdown/10'
                            : 'border-line bg-surface-1',
                      )}
                    >
                      <div className="flex items-center gap-4">
                        <span id={`p2h-l-${i.key}`} className="flex-1 text-section text-ink">
                          {i.label}
                        </span>
                        <fieldset aria-labelledby={`p2h-l-${i.key}`} className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            aria-pressed={v === true}
                            aria-label={tr('Aman')}
                            onClick={() => answer(i.key, true)}
                            className={cn(
                              'flex size-12 items-center justify-center rounded-control border-2',
                              v === true
                                ? 'border-st-operating bg-st-operating text-bg'
                                : 'border-line text-ink-2 hover:bg-surface-2',
                            )}
                          >
                            <Check className="size-6" />
                          </button>
                          <button
                            type="button"
                            aria-pressed={v === false}
                            aria-label={tr('Tidak aman')}
                            onClick={() => answer(i.key, false)}
                            className={cn(
                              'flex size-12 items-center justify-center rounded-control border-2',
                              v === false
                                ? 'border-st-breakdown bg-st-breakdown text-bg'
                                : 'border-line text-ink-2 hover:bg-surface-2',
                            )}
                          >
                            <X className="size-6" />
                          </button>
                        </fieldset>
                      </div>
                      {v === false ? (
                        <input
                          // biome-ignore lint/a11y/noAutofocus: X baru ditekan, operator langsung menulis alasan
                          autoFocus
                          autoComplete="off"
                          maxLength={200}
                          value={reasons[i.key] ?? ''}
                          onChange={(e) => setReasons((r) => ({ ...r, [i.key]: e.target.value }))}
                          aria-label={tr('Alasan tidak aman: {0}', i.label)}
                          aria-invalid={reasonMissing}
                          placeholder={tr('Alasan tidak aman, contoh: hose bocor di sisi kiri')}
                          className="h-12 w-full scroll-mb-32 rounded-control border border-st-breakdown/60 bg-surface-1 px-4 text-section text-ink placeholder:text-ink-3 focus:border-st-breakdown focus:outline-none"
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}

        <section aria-labelledby="p2h-hm-title" className="flex flex-col gap-3">
          <h2 id="p2h-hm-title" className="text-section font-semibold text-ink">
            {tr('Horse meter awal (jam)')}
            <Required />
          </h2>
          <div className="grid max-w-4xl grid-cols-2 gap-3 max-md:grid-cols-1">
            {/* HM terakhir dibuat menonjol: patokan operator sebelum mengetik */}
            <div className="flex flex-col justify-center gap-0.5 rounded-control border border-line bg-surface-2 px-5 py-3">
              <span className="text-dense text-ink-2">{tr('HM terakhir tercatat')}</span>
              <span className="tabular text-kpi font-semibold text-ink">
                {lastHm != null ? fmtHmInput(lastHm) : '-'}
                {lastHm != null ? (
                  <span className="ml-1.5 text-section font-medium text-ink-2">{tr('jam')}</span>
                ) : null}
              </span>
              <span className="text-dense text-ink-3">
                {lastHm != null
                  ? tr('HM awal harus sama atau lebih besar dari angka ini.')
                  : tr('Belum ada catatan HM untuk unit ini.')}
              </span>
            </div>
            {/* kotak input dibuat sebentuk kotak HM terakhir supaya tingginya sama */}
            <label
              htmlFor="p2h-hm"
              className={cn(
                'flex cursor-text flex-col justify-center gap-0.5 rounded-control border-2 px-5 py-3',
                hmBad
                  ? 'border-st-breakdown bg-st-breakdown/10'
                  : hm !== null
                    ? 'border-st-operating bg-surface-1'
                    : 'border-line bg-surface-1 focus-within:border-accent',
              )}
            >
              <span className="text-dense text-ink-2">{tr('HM sekarang di HM meter unit')}</span>
              <input
                id="p2h-hm"
                inputMode="decimal"
                autoComplete="off"
                value={hmText}
                onChange={(e) => {
                  setHmTouched(true)
                  setHmText(normalizeHmText(e.target.value))
                }}
                onFocus={(e) => e.currentTarget.select()}
                placeholder={tr('Contoh 12345,6')}
                aria-invalid={hmBad}
                aria-required
                aria-describedby="p2h-hm-hint"
                // scroll-mb: jangan ketutup bar tombol yang menempel di bawah saat input difokuskan
                className="tabular w-full scroll-mb-40 bg-transparent text-kpi font-semibold text-ink placeholder:text-section placeholder:font-normal placeholder:text-ink-3 focus:outline-none"
              />
              <span className="text-dense text-ink-3">
                {tr('Terisi dari HM terakhir, ganti sesuai angka di HM meter.')}
              </span>
            </label>
          </div>
          <p
            id="p2h-hm-hint"
            aria-live="polite"
            className={cn(
              'flex max-w-4xl items-start gap-2 text-section',
              hmBad
                ? 'rounded-control border border-st-breakdown/60 bg-st-breakdown/10 px-4 py-3 font-semibold text-ink'
                : 'text-ink-2',
            )}
          >
            {hmBad ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-st-breakdown" /> : null}
            {hmInvalid
              ? tr('Desimal pakai koma, maksimal 1 angka di belakang koma, contoh 12345,6')
              : hmTooLow && lastHm != null
                ? tr(
                    'HM {0} lebih kecil dari HM terakhir {1}. Cek lagi angka di HM meter.',
                    fmtHmInput(hm ?? 0),
                    fmtHmInput(lastHm),
                  )
                : hm !== null && lastHm != null && hm === lastHm
                  ? tr('Sama dengan HM terakhir. Ganti kalau angka di HM meter berbeda.')
                  : hm !== null && lastHm != null
                    ? tr('Naik {0} jam dari HM terakhir.', fmtHmInput(Math.round((hm - lastHm) * 10) / 10))
                    : tr('Baca angka di HM meter unit.')}
          </p>
        </section>
      </div>

      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-line bg-bg px-8 py-4 max-md:px-4 max-md:py-3">
        {error ? (
          <p className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink">
            {error}
          </p>
        ) : null}
        {/* yang masih kurang ditulis di sini, bukan di tombol, supaya teks tombol pendek di layar HP */}
        <p aria-live="polite" className="text-dense text-ink-2">
          {unanswered > 0
            ? tr('{0} poin belum dijawab.', String(unanswered))
            : noReason > 0
              ? tr('Tulis alasan {0} poin X.', String(noReason))
              : hm === null
                ? tr('Isi HM awal dulu.')
                : hmTooLow
                  ? tr('HM awal lebih kecil dari HM terakhir.')
                  : xKeys.length > 0
                    ? tr(
                        'Ada {0} poin X: unit tidak boleh mulai kerja. P2H tetap dikirim dan unit masuk breakdown supaya dispatcher bisa cari pengganti.',
                        String(xKeys.length),
                      )
                    : tr('Semua aman, siap mulai kerja.')}
        </p>
        <div className="flex items-center gap-3 max-md:gap-2">
          {/* poin yang sudah dijawab (termasuk X) tidak ditimpa */}
          <Button
            variant="secondary"
            size="touch"
            className="max-md:px-3"
            disabled={unanswered === 0}
            onClick={() =>
              setAnswers((a) => ({ ...Object.fromEntries(P2H_ITEM_KEYS.map((k) => [k, true])), ...a }))
            }
          >
            {unanswered === P2H_TOTAL ? tr('Semua aman') : tr('Sisanya aman')}
          </Button>
          <Button
            size="touch"
            variant={xKeys.length > 0 ? 'destructive' : 'default'}
            className="min-w-0 flex-1 whitespace-normal leading-tight"
            disabled={!ready || busy}
            onClick={() => void submit()}
          >
            {xKeys.length > 0 ? tr('Kirim P2H dan lapor breakdown') : tr('Mulai kerja')}
          </Button>
        </div>
      </div>
    </main>
  )
}

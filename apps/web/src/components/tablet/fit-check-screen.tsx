'use client'

import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { LabelText, RequiredMark } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { FIT_QUESTIONS, type FitAnswers, type FitKey, fitRisks } from '@/lib/fit-check'
import { localized, tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { LeaveUnitButton } from './setup-screens'

const QUESTIONS = localized(FIT_QUESTIONS)

/**
 * Langkah 4: form bugar selamat setelah P2H lolos, sebelum kartu Arahan penugasan. Semua pertanyaan wajib, plus
 * pernyataan jujur. Jawaban berisiko tetap boleh lanjut kerja: control room dapat alert dan pengawas memutuskan.
 */
export function FitCheckScreen({
  name,
  onDone,
  onLeave,
  onSessionEnded,
}: {
  name: string
  onDone: () => void | Promise<void>
  /** sudah keluar dari unit (sesi ditutup) */
  onLeave: () => void
  /** sesi ditutup dari luar, mis. operator diganti control room */
  onSessionEnded: () => void
}) {
  const [answers, setAnswers] = useState<Partial<FitAnswers>>({})
  const [honest, setHonest] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unanswered = QUESTIONS.filter((q) => answers[q.key] === undefined).length
  const complete = unanswered === 0 ? (answers as FitAnswers) : null
  const risky = complete ? fitRisks(complete).length > 0 : false
  const ready = complete !== null && honest

  async function submit() {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      await api('/api/tablet/fit-check', { method: 'POST', json: { answers: complete, honest } })
      await onDone()
    } catch (e) {
      // sudah terkirim (mis. ketuk dua kali): lanjut saja
      if (e instanceof ApiError && e.code === 'FIT_CHECK_DONE') await onDone()
      else if (e instanceof ApiError && e.status === 401) onSessionEnded()
      else setError(e instanceof ApiError ? e.message : tr('Form gagal dikirim, coba lagi'))
    } finally {
      setBusy(false)
    }
  }

  const pick = (key: FitKey, v: boolean) => setAnswers((a) => ({ ...a, [key]: v }))

  return (
    <main className="flex min-h-dvh flex-col">
      <div className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex items-start gap-4 max-md:flex-col max-md:gap-3">
          <div className="flex flex-1 flex-col gap-1">
            <h1 className="text-title font-semibold text-ink">{tr('Selamat datang, {0}', name)}</h1>
            <p className="text-section text-ink-2">
              {tr('Bugar selamat: jawab semua pertanyaan sebelum mulai kerja.')}
            </p>
          </div>
          <LeaveUnitButton onLeft={onLeave} className="shrink-0" />
        </div>
        <ul className="flex flex-col gap-3">
          {QUESTIONS.map((q) => {
            const v = answers[q.key]
            const isRisky = v !== undefined && v === q.riskyWhen
            return (
              <li
                key={q.key}
                className={cn(
                  'flex items-center gap-4 rounded-control border px-5 py-3 max-md:flex-col max-md:items-stretch max-md:gap-3 max-md:px-3',
                  isRisky ? 'border-st-delay bg-st-delay/10' : 'border-line bg-surface-1',
                )}
              >
                <span id={`fit-${q.key}`} className="flex-1 text-section text-ink">
                  {q.label}
                  <RequiredMark srLabel={tr('wajib')} />
                </span>
                <fieldset aria-labelledby={`fit-${q.key}`} className="grid shrink-0 grid-cols-2 gap-2">
                  {[true, false].map((opt) => {
                    const on = v === opt
                    return (
                      <button
                        key={String(opt)}
                        type="button"
                        aria-pressed={on}
                        onClick={() => pick(q.key, opt)}
                        className={cn(
                          'h-14 min-w-28 rounded-control border-2 px-4 text-section font-semibold',
                          on
                            ? opt === q.riskyWhen
                              ? 'border-st-delay bg-st-delay text-bg'
                              : 'border-accent-line bg-accent text-bg'
                            : 'border-line text-ink-2 hover:bg-surface-2',
                        )}
                      >
                        {opt ? tr('Ya') : tr('Tidak')}
                      </button>
                    )
                  })}
                </fieldset>
              </li>
            )
          })}
        </ul>
        <label className="flex min-h-16 cursor-pointer items-center gap-4 rounded-control border border-line bg-surface-1 px-5 max-md:px-3">
          <input
            type="checkbox"
            checked={honest}
            aria-required
            onChange={(e) => setHonest(e.target.checked)}
            className="size-7 shrink-0 accent-accent"
          />
          <span className="text-section text-ink">
            <LabelText required>{tr('Saya menjawab dengan jujur')}</LabelText>
          </span>
        </label>
      </div>

      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-line bg-bg px-8 py-4 max-md:px-4 max-md:py-3">
        {error ? (
          <p className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink">
            {error}
          </p>
        ) : null}
        <p aria-live="polite" className="flex items-start gap-2 text-dense text-ink-2">
          {risky ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-st-delay" aria-hidden /> : null}
          {unanswered > 0
            ? tr('{0} pertanyaan belum dijawab.', String(unanswered))
            : !honest
              ? tr('Centang pernyataan jujur dulu.')
              : risky
                ? tr('Ada jawaban berisiko: control room dan pengawas diberi tahu. Tetap boleh lanjut.')
                : tr('Siap, lanjut ke penugasan.')}
        </p>
        <Button size="touch" disabled={!ready || busy} onClick={() => void submit()}>
          {tr('Kirim')}
        </Button>
      </div>
    </main>
  )
}

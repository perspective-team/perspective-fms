'use client'

import { fmtHmInput, parseHm } from '@fms/domain'
import { History, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** HM diketik dengan satu standar: desimal koma. Titik otomatis jadi koma, huruf dibuang. */
export function normalizeHmText(s: string): string {
  return s.replace(/\./g, ',').replace(/[^\d,]/g, '')
}

/**
 * Input HM (horse meter) dengan kotak HM patokan besar di sampingnya, tinggi keduanya sama.
 * Dipakai P2H (HM awal) dan Shift selesai (HM akhir). `error` merah, `warning` kuning, selain itu `message` biasa;
 * pesan selalu di bawah kotak dan dibacakan lewat `aria-describedby`.
 */
export function HmField({
  id,
  label,
  refLabel,
  refValue,
  refHint,
  hint,
  value,
  onChange,
  error,
  warning,
  message,
  latest,
}: {
  id: string
  /** label di dalam kotak input */
  label: string
  /** label kotak patokan, mis. "HM terakhir tercatat" */
  refLabel: string
  refValue: number | null
  /** baris kecil di bawah angka patokan */
  refHint?: string
  /** baris kecil di bawah input */
  hint?: string
  value: string
  /** teks sudah dinormalisasi (desimal koma) */
  onChange: (text: string) => void
  error?: string | null
  warning?: string | null
  /** pesan biasa saat tidak ada error/peringatan */
  message?: ReactNode
  /** HM unit terakhir dari sistem (telemetri) untuk tombol "Pakai HM terakhir"; null = belum terbaca, tombol mati */
  latest?: number | null
}) {
  const hm = parseHm(value)
  const msgId = `${id}-hint`
  // HM meter tidak pernah mundur: telemetri yang tertinggal dari HM patokan diganti patokan, supaya tetap lolos cek
  const fill = latest == null ? null : Math.max(latest, refValue ?? 0)
  return (
    <>
      <div className="grid max-w-4xl grid-cols-2 gap-3 max-md:grid-cols-1">
        {/* HM patokan dibuat menonjol: acuan operator sebelum mengetik */}
        <div className="flex flex-col justify-center gap-0.5 rounded-control border border-line bg-surface-2 px-5 py-3">
          <span className="text-dense text-ink-2">{refLabel}</span>
          <span className="tabular text-kpi font-semibold text-ink">
            {refValue != null ? fmtHmInput(refValue) : '-'}
            {refValue != null ? (
              <span className="ml-1.5 text-section font-medium text-ink-2">{tr('jam')}</span>
            ) : null}
          </span>
          {refHint ? <span className="text-dense text-ink-3">{refHint}</span> : null}
        </div>
        {/* kotak input dibuat sebentuk kotak patokan supaya tingginya sama */}
        <label
          htmlFor={id}
          className={cn(
            'flex cursor-text flex-col justify-center gap-0.5 rounded-control border-2 px-5 py-3',
            error
              ? 'border-st-breakdown bg-st-breakdown/10'
              : warning
                ? 'border-st-delay bg-st-delay/10'
                : hm !== null
                  ? 'border-st-operating bg-surface-1'
                  : 'border-line bg-surface-1 focus-within:border-accent-line',
          )}
        >
          <span className="text-dense text-ink-2">{label}</span>
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(normalizeHmText(e.target.value))}
            onFocus={(e) => e.currentTarget.select()}
            placeholder={tr('Contoh 12345,6')}
            aria-invalid={!!error}
            aria-required
            aria-describedby={msgId}
            // scroll-mb: jangan ketutup bar tombol yang menempel di bawah saat input difokuskan
            className="tabular w-full scroll-mb-40 bg-transparent text-kpi font-semibold text-ink placeholder:text-section placeholder:font-normal placeholder:text-ink-3 focus:outline-none"
          />
          {hint ? <span className="text-dense text-ink-3">{hint}</span> : null}
        </label>
      </div>
      {latest !== undefined ? (
        <div className="flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            type="button"
            variant="secondary"
            size="touch"
            disabled={fill === null}
            onClick={() => fill !== null && onChange(fmtHmInput(fill))}
            className="max-md:w-full"
          >
            <History aria-hidden /> {tr('Pakai HM terakhir')}
          </Button>
          <span className="tabular text-dense text-ink-2">
            {fill !== null
              ? tr('HM unit di sistem {0} jam. Cocokkan dulu dengan HM meter.', fmtHmInput(fill))
              : tr('HM unit belum terbaca dari sistem, ketik dari HM meter.')}
          </span>
        </div>
      ) : null}
      <p
        id={msgId}
        aria-live="polite"
        className={cn(
          'flex max-w-4xl items-start gap-2 text-section',
          error
            ? 'rounded-control border border-st-breakdown/60 bg-st-breakdown/10 px-4 py-3 font-semibold text-ink'
            : warning
              ? 'rounded-control border border-st-delay/60 bg-st-delay/10 px-4 py-3 font-semibold text-ink'
              : 'text-ink-2',
        )}
      >
        {error ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-st-breakdown" /> : null}
        {!error && warning ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-st-delay" /> : null}
        {error ?? warning ?? message}
      </p>
    </>
  )
}

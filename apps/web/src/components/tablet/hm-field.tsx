'use client'

import { fmtHmInput } from '@fms/domain'
import { Gauge } from 'lucide-react'
import { tr } from '@/lib/i18n'

/**
 * HM unit baca saja (meeting 11 Des: operator tidak mengetik HM). Angkanya dari server (`systemHm`: HM terakhir
 * tercatat atau telemetri, mana yang lebih besar) dan disimpan server saat P2H / Shift selesai dikirim.
 * Dipakai P2H (HM awal) dan Shift selesai (HM akhir).
 */
export function HmReadout({ id, label, value }: { id: string; label: string; value: number | null }) {
  return (
    <div
      id={id}
      className="flex max-w-xl items-center gap-4 rounded-control border border-line bg-surface-2 px-5 py-3"
    >
      <Gauge className="size-7 shrink-0 text-ink-2" aria-hidden />
      <div className="flex flex-col gap-0.5">
        <span className="text-dense text-ink-2">{label}</span>
        <span className="tabular text-kpi font-semibold text-ink">
          {value != null ? fmtHmInput(value) : '-'}
          {value != null ? (
            <span className="ml-1.5 text-section font-medium text-ink-2">{tr('jam')}</span>
          ) : null}
        </span>
        <span className="text-dense text-ink-3">
          {value != null
            ? tr('Diambil otomatis dari HM terakhir unit, tidak perlu diketik.')
            : tr('HM unit belum ada di sistem. Lanjut saja, HM dicatat begitu tersedia.')}
        </span>
      </div>
    </div>
  )
}

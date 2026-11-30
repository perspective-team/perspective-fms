import type { P2hAction } from '@fms/domain'
import { localized, tr } from '@/lib/i18n'
import type { P2hFindingView } from '@/lib/p2h'
import { cn } from '@/lib/utils'

/** Arti kode bahaya dari aksinya (arti huruf beda per form: rev 003 AA = stop, form 2017 A = stop). */
export const P2H_ACTION = localized({
  stop: { short: 'Stop operasi', long: 'Rusak = unit tidak boleh jalan sebelum diperbaiki' },
  fix_24h: { short: 'Perbaiki 1 x 24 jam', long: 'Rusak = boleh jalan, perbaiki dalam 1 x 24 jam' },
  fix_shift: { short: 'Perbaiki 1 shift', long: 'Rusak = boleh jalan, perbaiki dalam 1 shift' },
  fix_weekly: { short: 'Perbaiki mingguan', long: 'Rusak = boleh jalan, perbaiki saat check mingguan' },
} satisfies Record<P2hAction, { short: string; long: string }>)

/** Chip kode bahaya P2H: huruf kode + teks aksi (tidak cuma warna). */
export function DangerChip({ code, action }: { code: string; action: P2hAction }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-control border px-2 py-0.5 text-label font-semibold text-ink',
        action === 'stop' ? 'border-st-breakdown bg-st-breakdown/10' : 'border-st-delay bg-st-delay/10',
      )}
    >
      <span className="tabular">{code}</span>
      <span className="font-normal text-ink-2">{P2H_ACTION[action].short}</span>
    </span>
  )
}

/**
 * Daftar poin X satu sesi (control room). Label = data template (form klien tampil apa adanya di mode Inggris);
 * sesi lama tanpa kode bahaya cuma menampilkan label.
 */
export function P2hFindingList({ items, className }: { items: P2hFindingView[]; className?: string }) {
  return (
    <ul className={cn('flex flex-col gap-1', className)}>
      {items.map((f) => (
        <li key={f.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
          <span>
            <span aria-hidden>X </span>
            {tr(f.label)}
            {f.reason ? <span className="text-ink-2"> ({f.reason})</span> : null}
          </span>
          {f.code && f.action ? <DangerChip code={f.code} action={f.action} /> : null}
        </li>
      ))}
    </ul>
  )
}

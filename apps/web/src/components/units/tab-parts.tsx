import { cn } from '@/lib/utils'

/** Kartu angka untuk tab detail unit: label kecil, angka besar, keterangan opsional. */
export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <section className="flex flex-col gap-1 rounded-control border border-line bg-surface-1 p-4">
      <h3 className="text-dense text-ink-2">{label}</h3>
      <p className="stretch-condensed tabular text-kpi font-semibold text-ink">{value}</p>
      {sub ? <p className="text-label text-ink-3">{sub}</p> : null}
    </section>
  )
}

/** Kotak pembungkus grafik atau tabel di tab detail unit. */
export function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <section className={cn('rounded-control border border-line bg-surface-1 p-4', className)}>
      {children}
    </section>
  )
}

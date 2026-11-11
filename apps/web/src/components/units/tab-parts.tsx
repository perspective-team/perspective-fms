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

/** Kelas sel tabel di tab detail unit: baris 48 px, padding horizontal 16 px. */
export const TH = 'h-10 px-4 text-label font-medium whitespace-nowrap text-ink-2'
export const TD = 'h-12 px-4 border-b border-line-subtle whitespace-nowrap'

/** Tabel di tab detail unit: judul, teks kosong kalau tidak ada baris, atau tabel dengan header lengket. */
export function TableSection({
  title,
  empty,
  isEmpty,
  children,
}: {
  title: string
  empty: string
  isEmpty: boolean
  children: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-control border border-line bg-surface-1">
      <header className="border-b border-line px-4 py-3">
        <h3 className="text-section font-semibold text-ink">{title}</h3>
      </header>
      {isEmpty ? (
        <p className="px-4 py-4 text-dense text-ink-2">{empty}</p>
      ) : (
        <div className="max-h-120 overflow-auto">
          <table className="w-full text-dense">{children}</table>
        </div>
      )}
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

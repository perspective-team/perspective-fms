import { Check, X } from 'lucide-react'
import { tr } from '@/lib/i18n'
import type { P2hItemAnswer } from '@/lib/p2h'
import { cn } from '@/lib/utils'
import { DangerChip } from './p2h-findings'

/** Jawaban per poin, dikelompokkan per bagian form. Rusak = ikon X + teks, bukan warna saja. */
export function ChecklistTable({ items }: { items: P2hItemAnswer[] }) {
  return (
    <div className="overflow-auto rounded-control border border-line">
      <table className="w-full text-dense">
        <thead className="bg-surface-2 text-label text-ink">
          <tr className="border-b border-line">
            <th className="px-3 py-2 text-left font-semibold">{tr('Poin')}</th>
            <th className="px-3 py-2 text-left font-semibold">{tr('Jawaban')}</th>
            <th className="px-3 py-2 text-left font-semibold">{tr('Kode bahaya')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {items.map((it, i) => (
            <Row
              key={it.key}
              it={it}
              newSection={it.section !== null && it.section !== items[i - 1]?.section}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Row({ it, newSection }: { it: P2hItemAnswer; newSection: boolean }) {
  return (
    <>
      {newSection ? (
        <tr className="bg-surface-2">
          <th
            colSpan={3}
            scope="colgroup"
            className="px-3 py-1.5 text-left text-label font-semibold text-ink-2"
          >
            {it.section}
          </th>
        </tr>
      ) : null}
      <tr className={cn(it.ok === false && 'bg-st-breakdown/10')}>
        <td className="px-3 py-1.5 text-ink">
          {tr(it.label)}
          {it.reason ? <span className="block text-label text-ink-2">{it.reason}</span> : null}
        </td>
        <td className="px-3 py-1.5">
          {it.ok === null ? (
            <span className="text-ink-3">-</span>
          ) : it.ok ? (
            <span className="inline-flex items-center gap-1 text-ink">
              <Check className="size-3.5 text-st-operating" aria-hidden />
              {tr('Baik')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-ink">
              <X className="size-3.5 text-st-breakdown" aria-hidden />
              {tr('Rusak')}
            </span>
          )}
        </td>
        <td className="px-3 py-1.5">
          {it.code && it.action ? (
            <DangerChip code={it.code} action={it.action} />
          ) : (
            <span className="text-ink-3">-</span>
          )}
        </td>
      </tr>
    </>
  )
}

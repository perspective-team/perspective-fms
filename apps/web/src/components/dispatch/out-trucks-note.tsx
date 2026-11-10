'use client'

import { Wrench } from 'lucide-react'
import { tr } from '@/lib/i18n'
import { useUnitsField } from '@/lib/live/store'
import { STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Catatan di bawah MF: truk fleet yang sedang breakdown/maintenance tidak dihitung ("MF tanpa DT-204 (breakdown)"). */
export function OutTrucksNote({ ids, className }: { ids: readonly string[]; className?: string }) {
  const st = useUnitsField('st')
  if (ids.length === 0) return null
  const list = ids
    .map((id) => {
      const s = st[id]
      return s ? `${id} (${STATUS_LABEL[s].toLowerCase()})` : id
    })
    .join(', ')
  return (
    <p className={cn('flex items-start gap-1 text-label text-ink-2', className)}>
      <Wrench className="mt-0.5 size-3 shrink-0 text-st-breakdown" aria-hidden />
      <span>{tr('MF tanpa {0}', list)}</span>
    </p>
  )
}

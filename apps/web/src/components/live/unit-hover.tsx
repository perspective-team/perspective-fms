'use client'

import { fmtQty } from '@fms/domain'
import { create } from 'zustand'
import { tr } from '@/lib/i18n'
import { useUnits } from '@/lib/live/store'
import { usePayloadUnit } from '@/lib/materials'
import { reasonText, useReasonName } from '@/lib/queries'
import { ACTIVITY_LABEL } from '@/lib/status'
import { StatusBadge } from './status-badge'

export type UnitHover = { id: string; x: number; y: number; w: number; h: number }

/** Store terpisah supaya gerak mouse cuma me-render kartu ini, bukan seluruh Peta Live. */
export const useUnitHover = create<{ hover: UnitHover | null }>(() => ({ hover: null }))
export const setUnitHover = (hover: UnitHover | null) => useUnitHover.setState({ hover })

const CARD_W = 248
const CARD_H = 150

/** Kartu info singkat saat kursor di atas unit (tanpa klik). */
export function UnitHoverCard({ hidden }: { hidden?: boolean }) {
  const hover = useUnitHover((s) => s.hover)
  const u = useUnits((s) => (hover ? s.units[hover.id] : undefined))
  const reasonName = useReasonName(u?.rs)
  const payloadUnit = usePayloadUnit()
  if (!hover || !u || hidden) return null
  const left = hover.x + 16 + CARD_W > hover.w ? hover.x - 16 - CARD_W : hover.x + 16
  const top = Math.min(Math.max(8, hover.y - 20), hover.h - CARD_H - 8)
  const act = u.st === 'operating' || u.st === 'delay' ? u.act : null
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 rounded-float border border-line bg-surface-1 p-3 shadow-float"
      style={{ left, top, width: CARD_W }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="stretch-dense text-ui font-semibold text-ink">{u.id}</span>
        {u.fl && <span className="text-label text-ink-2">{tr('Fleet {0}', u.fl)}</span>}
      </div>
      <StatusBadge status={u.st} reason={reasonText(u.rs, reasonName)} className="mt-1" />
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense">
        {act && (
          <>
            <dt className="text-ink-2">{tr('Aktivitas')}</dt>
            <dd className="text-right text-ink">{ACTIVITY_LABEL[act]}</dd>
          </>
        )}
        <dt className="text-ink-2">{tr('Speed')}</dt>
        <dd className={`tabular text-right ${u.ovs ? 'text-sev-serious' : 'text-ink'}`}>
          {u.limit != null ? tr('{0} / {1} km/jam', u.spd, u.limit) : tr('{0} km/jam', u.spd)}
        </dd>
        <dt className="text-ink-2">Payload</dt>
        <dd className="tabular text-right text-ink">
          {u.payload ? fmtQty(u.payload, payloadUnit(u.fl), 1) : tr('Kosong')}
        </dd>
        <dt className="text-ink-2">{tr('Lokasi')}</dt>
        <dd className="truncate text-right text-ink">{u.loc ?? '-'}</dd>
      </dl>
    </div>
  )
}

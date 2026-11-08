'use client'

import { fmtQty, shiftAt } from '@fms/domain'
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { tr } from '@/lib/i18n'
import { liveOperator } from '@/lib/live/operator'
import { siteNow, useUnits } from '@/lib/live/store'
import { usePayloadUnit } from '@/lib/materials'
import { reasonText, useOperators, useReasonName, useUnitsMaster } from '@/lib/queries'
import { ACTIVITY_LABEL } from '@/lib/status'
import { StatusBadge } from './status-badge'

export type UnitHover = { id: string; x: number; y: number; w: number; h: number }

/** Store terpisah supaya gerak mouse cuma me-render kartu ini, bukan seluruh Peta Live. */
export const useUnitHover = create<{ hover: UnitHover | null }>(() => ({ hover: null }))
export const setUnitHover = (hover: UnitHover | null) => useUnitHover.setState({ hover })

// lebar kartu ikut isi (tanpa elipsis), dibatasi supaya tidak menutupi peta
const CARD_MIN_W = 248
const CARD_MAX_W = 340
const CARD_H = 190

/** Durasi sebagai jam:menit:detik (berdetak tiap detik, beda dengan fmtDuration yang berhenti di menit). */
function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** Kartu info singkat saat kursor di atas unit (tanpa klik). */
export function UnitHoverCard({ hidden }: { hidden?: boolean }) {
  const hover = useUnitHover((s) => s.hover)
  const u = useUnits((s) => (hover ? s.units[hover.id] : undefined))
  const reasonName = useReasonName(u?.rs)
  const payloadUnit = usePayloadUnit()
  const masters = useUnitsMaster()
  const operators = useOperators()
  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  // durasi kerja berjalan tiap detik selama kartu tampil
  const [, tick] = useState(0)
  const shown = !!hover && !hidden
  useEffect(() => {
    if (!shown) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [shown])
  if (!hover || !u || hidden) return null
  // dekat tepi kanan: tempel sisi kanan kartu ke kiri kursor (lebar kartu ikut isi)
  const side =
    hover.x + 16 + CARD_MAX_W > hover.w ? { right: hover.w - hover.x + 16 } : { left: hover.x + 16 }
  const top = Math.min(Math.max(8, hover.y - 20), hover.h - CARD_H - 8)
  const act = u.st === 'operating' || u.st === 'delay' ? u.act : null
  const now = siteNow()
  const shift = shiftAt(now)
  const master = masters.data?.find((m) => m.id === u.id)
  const operator = liveOperator({
    loggedIn: u.loggedIn,
    operatorId: u.operatorId,
    names,
    rosterName: shift.code === 'DS' ? master?.crewAName : master?.crewBName,
  })
  // kerja dihitung sejak login (kalau terlihat sejak halaman dibuka) atau awal shift, mana yang lebih akhir
  const workFrom = Math.max(shift.start.getTime(), u.loginAt ? new Date(u.loginAt).getTime() : 0)
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 w-max rounded-float border border-line bg-surface-1 p-3 shadow-float"
      style={{ ...side, top, minWidth: CARD_MIN_W, maxWidth: CARD_MAX_W }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="stretch-dense text-ui font-semibold text-ink">{u.id}</span>
        {u.fl && <span className="text-label text-ink-2">{tr('Fleet {0}', u.fl)}</span>}
      </div>
      <StatusBadge status={u.st} reason={reasonText(u.rs, reasonName)} className="mt-1" />
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense">
        <dt className="text-ink-2">Operator</dt>
        <dd className="text-right text-ink">
          {operator.name ?? '-'}
          {operator.scheduled && operator.name ? (
            <span className="text-label text-ink-3"> {tr('terjadwal')}</span>
          ) : null}
        </dd>
        {!operator.scheduled ? (
          <>
            <dt className="text-ink-2">{tr('Durasi kerja')}</dt>
            <dd className="tabular text-right text-ink">
              {clock(now.getTime() - workFrom)}
            </dd>
          </>
        ) : null}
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
        <dd className="text-right text-ink">{u.loc ?? '-'}</dd>
      </dl>
    </div>
  )
}

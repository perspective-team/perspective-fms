'use client'

import { fmtDistance } from '@fms/domain'
import { distance, point } from '@turf/turf'
import { LocateFixed } from 'lucide-react'
import { StatusDot } from '@/components/live/status-badge'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { useUnits } from '@/lib/live/store'
import { ACTIVITY_LABEL } from '@/lib/status'
import type { TabletState } from './types'

/**
 * Info unit lain yang dipencet di peta tablet (feedback 12 Nov): isi mirip kartu hover Site Monitor, tanpa nama
 * operator (data roster control room). Kamera ikut unit itu sampai operator menekan "Kembali ke unit saya".
 */
export function OtherUnitCard({
  id,
  myId,
  delayCodes,
  onBack,
}: {
  id: string
  myId: string
  delayCodes: TabletState['delayCodes']
  onBack: () => void
}) {
  const u = useUnits((s) => s.units[id])
  const me = useUnits((s) => s.units[myId])
  if (!u) return null
  const reasonName = u.rs ? delayCodes.find((c) => c.code === u.rs)?.name : undefined
  const act = u.st === 'operating' || u.st === 'delay' ? u.act : null
  const meters = me ? distance(point([me.lon, me.lat]), point([u.lon, u.lat]), { units: 'meters' }) : null
  const rows: [string, string][] = [
    ...(act ? [[tr('Aktivitas'), ACTIVITY_LABEL[act]] as [string, string]] : []),
    [tr('Kecepatan'), u.lim != null ? tr('{0} / {1} km/jam', u.spd, u.lim) : tr('{0} km/jam', u.spd)],
    [tr('Muatan'), u.ld ? tr('Bermuatan') : tr('Kosong')],
    [tr('Lokasi'), u.loc ?? '-'],
    ...(meters != null ? [[tr('Jarak dari saya'), fmtDistance(meters)] as [string, string]] : []),
  ]
  return (
    <section
      aria-label={tr('Info {0}', u.id)}
      className="absolute right-3 bottom-3 left-3 flex flex-col gap-3 rounded-float border border-line bg-surface-1 p-4 shadow-float md:right-auto md:w-96"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="stretch-condensed text-title font-bold text-ink">{u.id}</span>
        {u.fl ? <span className="text-dense text-ink-2">{tr('Fleet {0}', u.fl)}</span> : null}
      </div>
      <StatusDot status={u.st} reason={reasonName ?? u.rs ?? undefined} className="text-section" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-section">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-2">{k}</dt>
            <dd className="tabular text-right text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <Button size="touch" className="h-14 text-section" onClick={onBack}>
        <LocateFixed className="size-5" aria-hidden />
        {tr('Kembali ke unit saya')}
      </Button>
    </section>
  )
}

'use client'

import { classifyMatchFactor, fmtNumber } from '@fms/domain'
import { type FleetLive, isHauler, type UnitStatus } from '@fms/shared'
import { ChevronLeft, Search } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { OutTrucksNote } from '@/components/dispatch/out-trucks-note'
import { Badge } from '@/components/live/status-badge'
import { localized, tr } from '@/lib/i18n'
import { useLive, useUnits, useUnitsField } from '@/lib/live/store'
import { type FleetMaster, type UnitMaster, useReasonNames } from '@/lib/queries'
import { ACTIVITY_LABEL, STATUS_DOT, STATUS_LABEL, STATUS_ORDER, STATUS_TONE } from '@/lib/status'
import { cn } from '@/lib/utils'

type Group = { key: string; title: string; subtitle?: string; fleet?: FleetLive; unitIds: string[] }

const MF_TONE = {
  over: 'text-st-delay',
  under: 'text-sev-serious',
  balanced: 'text-st-operating',
  idle: 'text-ink-3',
} as const

const MF_TEXT = localized(
  localized(
    localized({
      over: 'kelebihan truk',
      under: 'gantung (kurang truk)',
      balanced: 'seimbang',
      idle: 'tidak aktif',
    } as const),
  ),
)

export function FleetPanel({
  units,
  fleets,
  onCollapse,
}: {
  units: UnitMaster[]
  fleets: FleetMaster[]
  onCollapse: () => void
}) {
  // cuma status & fleet: posisi/speed baru tidak membuat seluruh panel render ulang
  const stOf = useUnitsField('st')
  const flOf = useUnitsField('fl')
  const kpiFleets = useLive((s) => s.kpi?.fleets)
  const selected = useLive((s) => s.selectedUnitId)
  const select = useLive((s) => s.select)
  const reasons = useReasonNames()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<UnitStatus | 'all'>('all')

  const groups = useMemo<Group[]>(() => {
    const byFleet = new Map<string, string[]>()
    const unassigned: string[] = []
    const support: string[] = []
    const loaderIds = new Set(fleets.map((f) => f.loaderUnitId))
    for (const u of units) {
      const fl = flOf[u.id] ?? u.fleetId
      if (isHauler(u.cls)) {
        if (fl) byFleet.set(fl, [...(byFleet.get(fl) ?? []), u.id])
        else unassigned.push(u.id)
      } else if (!loaderIds.has(u.id)) support.push(u.id)
    }
    const out: Group[] = fleets.map((f) => ({
      key: f.id,
      title: f.name,
      subtitle: `${f.loaderUnitId} ${f.materialName}${f.dumpName ? tr(', ke {0}', f.dumpName) : ''}`,
      fleet: kpiFleets?.find((k) => k.id === f.id),
      unitIds: [f.loaderUnitId, ...(byFleet.get(f.id) ?? []).sort()],
    }))
    out.push({ key: 'support', title: 'Support', unitIds: support.sort() })
    if (unassigned.length)
      out.push({ key: 'none', title: tr('Tanpa assignment'), unitIds: unassigned.sort() })
    return out
  }, [units, fleets, flOf, kpiFleets])

  const needle = q.trim().toUpperCase()
  const visible = (id: string) => {
    if (needle && !id.includes(needle)) return false
    if (status !== 'all' && stOf[id] !== status) return false
    return true
  }
  const counts = useMemo(() => {
    const c: Partial<Record<UnitStatus, number>> = {}
    for (const st of Object.values(stOf)) c[st] = (c[st] ?? 0) + 1
    return c
  }, [stOf])

  return (
    <section
      aria-label={tr('Armada')}
      className="flex h-full flex-col overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float"
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <h2 className="text-section font-semibold text-ink">{tr('Armada')}</h2>
        <span className="tabular text-dense text-ink-2">{tr('{0} unit', Object.keys(stOf).length)}</span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label={tr('Ciutkan panel armada')}
          className="ml-auto flex size-8 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <ChevronLeft className="size-4" />
        </button>
      </header>
      <div className="flex flex-col gap-2 border-b border-line p-3">
        <label className="relative block">
          <span className="sr-only">{tr('Cari unit')}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            id="unit-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr('Cari kode unit')}
            className="h-8 w-full rounded-control border border-line bg-surface-2 pr-2 pl-8 text-dense text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent-line"
          />
        </label>
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">{tr('Filter status')}</legend>
          {(['all', ...STATUS_ORDER] as const).map((s) => {
            const n = s === 'all' ? Object.keys(stOf).length : (counts[s] ?? 0)
            if (s !== 'all' && n === 0) return null
            return (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-control border px-2 text-label',
                  status === s
                    ? 'border-accent-line/60 bg-surface-3 text-ink'
                    : 'border-line text-ink-2 hover:bg-surface-2',
                )}
              >
                {s !== 'all' ? (
                  <span aria-hidden className={cn('size-1.5 rounded-full', STATUS_DOT[s])} />
                ) : null}
                {s === 'all' ? tr('Semua') : STATUS_LABEL[s]}
                <span className="tabular text-ink-3">{n}</span>
              </button>
            )
          })}
        </fieldset>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g) => {
          const ids = g.unitIds.filter(visible)
          if (ids.length === 0) return null
          const band = g.fleet ? classifyMatchFactor(g.fleet.active ? g.fleet.mf : 0) : null
          return (
            <div key={g.key} className="border-b border-line-subtle">
              <div className="sticky top-0 z-10 flex flex-col gap-0.5 bg-surface-1 px-3 pt-2.5 pb-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-ui font-semibold text-ink">{g.title}</h3>
                  {g.fleet && band ? (
                    <span
                      className={cn('tabular text-dense font-medium', MF_TONE[band])}
                      title={tr('Match factor: {0}', MF_TEXT[band])}
                    >
                      MF {fmtNumber(g.fleet.mf, 2)}
                    </span>
                  ) : null}
                </div>
                {g.subtitle ? <p className="truncate text-label text-ink-2">{g.subtitle}</p> : null}
                {g.fleet?.active ? (
                  <p className="tabular text-label text-ink-3">
                    {tr(
                      '{0} truk, antri {1} mnt/rit, {2} rit',
                      g.fleet.trucks.length,
                      fmtNumber(g.fleet.queueMin, 1),
                      fmtNumber(g.fleet.ritase),
                    )}
                  </p>
                ) : g.fleet ? (
                  <p className="text-label text-ink-3">{tr('Fleet tidak aktif')}</p>
                ) : null}
                {g.fleet?.active ? <OutTrucksNote ids={g.fleet.outTrucks ?? []} /> : null}
              </div>
              <ul className="pb-1">
                {ids.map((id) => (
                  <UnitRow key={id} id={id} selected={id === selected} onSelect={select} reasons={reasons} />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Satu baris unit. Langganan field unit ini saja, jadi cuma baris yang datanya berubah yang render ulang. */
export const UnitRow = memo(function UnitRow({
  id,
  selected,
  onSelect,
  reasons,
}: {
  id: string
  selected: boolean
  onSelect: (id: string) => void
  /** dari `useReasonNames()` di induk */
  reasons: Map<string, string>
}) {
  const { st, act, spd, rs } = useUnits(
    useShallow((s) => {
      const u = s.units[id]
      return { st: u?.st, act: u?.act, spd: u?.spd, rs: u?.rs }
    }),
  )
  const reasonName = rs ? (reasons.get(rs) ?? null) : null
  const showActivity = (st === 'operating' || st === 'delay') && act
  const withReason = st === 'standby' || st === 'maintenance' || st === 'delay'
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(id)}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-2',
          selected && 'bg-surface-3',
        )}
      >
        <span className="stretch-dense text-dense font-semibold text-ink">{id}</span>
        <span className="min-w-0">
          <Badge tone={st ? STATUS_TONE[st] : 'offline'}>
            {st
              ? showActivity
                ? ACTIVITY_LABEL[showActivity]
                : withReason && reasonName
                  ? `${STATUS_LABEL[st]}, ${reasonName}`
                  : STATUS_LABEL[st]
              : tr('Belum ada data')}
          </Badge>
        </span>
        <span className="tabular text-right text-dense text-ink-2">
          {spd && spd > 0 ? tr('{0} km/jam', spd) : ''}
        </span>
      </button>
    </li>
  )
})

'use client'

import { classifyMatchFactor, fmtNumber } from '@fms/domain'
import type { FleetLive, UnitStatus } from '@fms/shared'
import { ChevronLeft, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { localized, tr } from '@/lib/i18n'
import { useLive, useUnits } from '@/lib/live/store'
import type { FleetMaster, UnitMaster } from '@/lib/queries'
import { ACTIVITY_LABEL, STATUS_DOT, STATUS_LABEL, STATUS_ORDER } from '@/lib/status'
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
      under: 'excavator nunggu',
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
  const live = useUnits((s) => s.units)
  const kpiFleets = useLive((s) => s.kpi?.fleets)
  const selected = useLive((s) => s.selectedUnitId)
  const select = useLive((s) => s.select)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<UnitStatus | 'all'>('all')

  const groups = useMemo<Group[]>(() => {
    const byFleet = new Map<string, string[]>()
    const unassigned: string[] = []
    const support: string[] = []
    const loaderIds = new Set(fleets.map((f) => f.loaderUnitId))
    for (const u of units) {
      const fl = live[u.id]?.fl ?? u.fleetId
      if (u.cls === 'dump_truck') {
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
  }, [units, fleets, live, kpiFleets])

  const needle = q.trim().toUpperCase()
  const visible = (id: string) => {
    if (needle && !id.includes(needle)) return false
    if (status !== 'all' && live[id]?.st !== status) return false
    return true
  }
  const counts = useMemo(() => {
    const c: Partial<Record<UnitStatus, number>> = {}
    for (const u of Object.values(live)) c[u.st] = (c[u.st] ?? 0) + 1
    return c
  }, [live])

  return (
    <section
      aria-label={tr('Armada')}
      className="flex h-full flex-col overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float backdrop-blur"
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <h2 className="text-section font-semibold text-ink">{tr('Armada')}</h2>
        <span className="tabular text-dense text-ink-2">{tr('{0} unit', Object.keys(live).length)}</span>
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
            placeholder={tr('Cari unit, contoh DT-204')}
            className="h-8 w-full rounded-control border border-line bg-surface-2 pr-2 pl-8 text-dense text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
          />
        </label>
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">{tr('Filter status')}</legend>
          {(['all', ...STATUS_ORDER] as const).map((s) => {
            const n = s === 'all' ? Object.keys(live).length : (counts[s] ?? 0)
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
                    ? 'border-accent/60 bg-surface-3 text-ink'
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
              </div>
              <ul className="pb-1">
                {ids.map((id) => {
                  const u = live[id]
                  const isSel = id === selected
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => select(id)}
                        aria-current={isSel ? 'true' : undefined}
                        className={cn(
                          'grid w-full grid-cols-[14px_64px_1fr_auto] items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-2',
                          isSel && 'bg-surface-3',
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'size-2 rounded-full',
                            u ? STATUS_DOT[u.st] : 'bg-st-offline',
                            u?.st === 'offline' && 'opacity-60',
                          )}
                        />
                        <span className="stretch-dense text-dense font-semibold text-ink">{id}</span>
                        <span className="truncate text-dense text-ink-2">
                          {u
                            ? u.st === 'operating' || u.st === 'delay'
                              ? u.act
                                ? ACTIVITY_LABEL[u.act]
                                : STATUS_LABEL[u.st]
                              : STATUS_LABEL[u.st]
                            : tr('Belum ada data')}
                        </span>
                        <span className="tabular text-right text-dense text-ink-2">
                          {u && u.spd > 0 ? tr('{0} km/jam', u.spd) : ''}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

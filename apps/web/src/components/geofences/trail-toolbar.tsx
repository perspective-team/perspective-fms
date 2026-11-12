'use client'

import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { type TrailHours, useFleets, type useTrail } from '@/lib/queries'
import { cn } from '@/lib/utils'

const SELECT =
  'h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink disabled:opacity-50'

/** Toolbar kanan atas peta Site Editor: jendela jejak, fleet, muat ulang, dan status/legenda. */
export function TrailToolbar({
  hours,
  fleetId,
  onHours,
  onFleet,
  query,
  className,
}: {
  hours: TrailHours
  fleetId: string
  onHours: (h: TrailHours) => void
  onFleet: (id: string) => void
  query: ReturnType<typeof useTrail>
  className?: string
}) {
  const fleets = useFleets()
  const on = hours > 0
  return (
    <div className={cn('w-80 rounded-control border border-line bg-surface-1/95 p-2 shadow-sm', className)}>
      <div className="flex items-center gap-1.5">
        <label htmlFor="trail-hours" className="text-label font-semibold text-ink-2">
          {tr('Jejak')}
        </label>
        <select
          id="trail-hours"
          value={hours}
          onChange={(e) => onHours(Number(e.target.value) as TrailHours)}
          className={SELECT}
        >
          <option value={0}>{tr('Mati')}</option>
          <option value={1}>{tr('1 jam')}</option>
          <option value={8}>{tr('8 jam')}</option>
          <option value={24}>{tr('24 jam')}</option>
        </select>
        <select
          aria-label={tr('Fleet jejak')}
          value={fleetId}
          disabled={!on}
          onChange={(e) => onFleet(e.target.value)}
          className={cn(SELECT, 'min-w-0 flex-1')}
        >
          <option value="">{tr('Semua fleet')}</option>
          {(fleets.data ?? [])
            .filter((f) => f.isActive || f.id === fleetId)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
        </select>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={tr('Muat ulang')}
          title={tr('Muat ulang')}
          disabled={!on || query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw className={cn(query.isFetching && 'animate-spin')} />
        </Button>
      </div>
      {on ? <TrailStatus query={query} /> : null}
    </div>
  )
}

function TrailStatus({ query }: { query: ReturnType<typeof useTrail> }) {
  if (query.isPending) return <p className="mt-1.5 text-label text-ink-3">{tr('Memuat jejak')}</p>
  if (query.isError)
    return (
      <p className="mt-1.5 flex items-center gap-2 text-label text-st-breakdown">
        {tr('Jejak gagal dimuat.')}
        <button type="button" className="underline" onClick={() => void query.refetch()}>
          {tr('Coba lagi')}
        </button>
      </p>
    )
  if (query.data.geojson.features.length === 0)
    return <p className="mt-1.5 text-label text-ink-3">{tr('Belum ada jejak di jendela ini')}</p>
  return (
    <p className="mt-1.5 flex items-center gap-2 text-label text-ink-2">
      <span aria-hidden className="flex items-center gap-1">
        <span className="h-px w-3 rounded-full bg-ink-2 opacity-40" />
        <span className="h-1 w-3 rounded-full bg-ink-2" />
      </span>
      {tr('tipis = jarang dilewati, tebal = sering')}
    </p>
  )
}

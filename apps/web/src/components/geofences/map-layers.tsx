'use client'

import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { tr } from '@/lib/i18n'
import { type TrailHours, useFleets, type useTrail } from '@/lib/queries'
import { cn } from '@/lib/utils'

const SELECT =
  'h-7 rounded-control border border-line bg-surface-2 px-1.5 text-label text-ink disabled:opacity-50'

type TrailControl = {
  hours: TrailHours
  fleetId: string
  onHours: (h: TrailHours) => void
  onFleet: (id: string) => void
  query: ReturnType<typeof useTrail>
}

/**
 * Satu grup lapisan peta (kanan atas): sakelar STA, rambu, dan jejak hauler (cuma di Site Editor).
 * Jejak mati = sakelar off; saat on, periode, fleet, dan muat ulang tampil di bawahnya.
 */
export function MapLayers({
  showSta,
  onSta,
  showSigns,
  onSigns,
  trail,
  className,
}: {
  showSta: boolean
  onSta: (v: boolean) => void
  showSigns: boolean
  onSigns: (v: boolean) => void
  trail?: TrailControl
  className?: string
}) {
  return (
    <fieldset
      className={cn('w-64 rounded-control border border-line bg-surface-1/95 p-2 shadow-sm', className)}
    >
      {/* float: legend tetap di dalam kotak, bukan di garis tepi fieldset */}
      <legend className="float-left w-full px-1 pb-1 text-label font-semibold text-ink-2">
        {tr('Lapisan peta')}
      </legend>
      <LayerSwitch
        id="layer-sta"
        label="STA"
        hint={tr('Titik STA jalan, mulai zoom 15')}
        checked={showSta}
        onChange={onSta}
      />
      <LayerSwitch
        id="layer-signs"
        label={tr('Rambu')}
        hint={tr('Rambu jalan, mulai zoom 14,5')}
        checked={showSigns}
        onChange={onSigns}
      />
      {trail ? <TrailRows {...trail} /> : null}
    </fieldset>
  )
}

function LayerSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string
  label: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="clear-left flex items-center justify-between gap-2 rounded-control px-1 py-1 hover:bg-surface-2">
      <label htmlFor={id} title={hint} className="flex-1 cursor-pointer text-dense text-ink">
        {label}
      </label>
      <Switch id={id} size="sm" checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

function TrailRows({ hours, fleetId, onHours, onFleet, query }: TrailControl) {
  const fleets = useFleets()
  // periode terakhir diingat supaya sakelar on lagi kembali ke pilihan sebelumnya
  const [period, setPeriod] = useState<Exclude<TrailHours, 0>>(8)
  const on = hours > 0
  return (
    <>
      <LayerSwitch
        id="layer-trail"
        label={tr('Jejak')}
        hint={tr('Jejak hauler, tebal = sering dilewati')}
        checked={on}
        onChange={(v) => onHours(v ? period : 0)}
      />
      {on ? (
        <div className="mt-1 border-t border-line-subtle px-1 pt-2">
          <div className="flex items-center gap-1.5">
            <select
              aria-label={tr('Periode jejak')}
              value={hours}
              onChange={(e) => {
                const h = Number(e.target.value) as Exclude<TrailHours, 0>
                setPeriod(h)
                onHours(h)
              }}
              className={SELECT}
            >
              <option value={1}>{tr('1 jam')}</option>
              <option value={8}>{tr('8 jam')}</option>
              <option value={24}>{tr('24 jam')}</option>
            </select>
            <select
              aria-label={tr('Fleet jejak')}
              value={fleetId}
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
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw className={cn(query.isFetching && 'animate-spin')} />
            </Button>
          </div>
          <TrailStatus query={query} />
        </div>
      ) : null}
    </>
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
        <span className="h-px w-3 rounded-full bg-accent opacity-50" />
        <span className="h-1 w-3 rounded-full bg-accent" />
      </span>
      {tr('kuning tipis = jarang dilewati, tebal = sering')}
    </p>
  )
}

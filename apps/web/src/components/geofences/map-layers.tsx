'use client'

import { fmtDistance, fmtNumber } from '@fms/domain'
import { Footprints, Hexagon, Layers, PanelLeftClose, RefreshCw } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { localized, tr } from '@/lib/i18n'
import { type TrailHours, useFleets, type useTrail } from '@/lib/queries'
import { useStored } from '@/lib/use-stored'
import { cn } from '@/lib/utils'
import { GF_TYPE_DOT, GF_TYPE_LABEL, type GfType } from './labels'

const SELECT =
  'h-7 rounded-control border border-line bg-surface-2 px-1.5 text-label text-ink disabled:opacity-50'

type Period = Exclude<TrailHours, 0>
const PERIODS: readonly Period[] = [1, 8, 24, 72, 168]
const periodLabel = (h: TrailHours) =>
  h === 1
    ? tr('1 jam')
    : h === 8
      ? tr('8 jam')
      : h === 24
        ? tr('24 jam')
        : h === 72
          ? tr('3 hari')
          : tr('7 hari')

type TrailControl = {
  hours: TrailHours
  fleetId: string
  onHours: (h: TrailHours) => void
  onFleet: (id: string) => void
  query: ReturnType<typeof useTrail>
}

/** Contoh garis untuk legenda: isi + tepi, warna dari token. */
function LineSwatch({ fill, edge }: { fill: string; edge: string }) {
  return <span aria-hidden className={cn('h-1.5 w-4 shrink-0 rounded-full ring-2', fill, edge)} />
}

const SWATCH_STA = (
  <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-gf-waypoint ring-1 ring-bg" />
)
const SWATCH_SIGN = (
  <span
    aria-hidden
    className="size-2.5 shrink-0 rotate-45 rounded-sign border-2 border-sign-rim bg-sign-face"
  />
)
const SWATCH_DESIGN = <span aria-hidden className="h-0.5 w-4 shrink-0 rounded-full bg-map-design" />
const SWATCH_TRAIL = (
  <span aria-hidden className="flex w-4 shrink-0 flex-col gap-0.5">
    <span className="h-px w-full rounded-full bg-accent opacity-50" />
    <span className="h-1 w-full rounded-full bg-accent" />
  </span>
)

/**
 * Tampilan peta Site Editor dan `/site`: panel menempel di kiri peta (tidak menutupi peta).
 * Tersembunyi = strip tegak tipis; terbuka = sakelar lapisan (STA, rambu, desain pit) dengan
 * contoh warnanya, lalu legenda yang cuma memuat yang memang tergambar. Buka/tutup diingat per browser.
 * Jejak hauler punya tombol sendiri di atas peta (`TrailButton`).
 */
export function MapLayers({
  showSta,
  onSta,
  showSigns,
  onSigns,
  showDesign,
  onDesign,
  gfTypes,
  inactiveRoads,
  showRoute,
  className,
}: {
  /** ada ruas nonaktif (garis putus) di peta */
  inactiveRoads: boolean
  showSta: boolean
  onSta: (v: boolean) => void
  showSigns: boolean
  onSigns: (v: boolean) => void
  showDesign: boolean
  onDesign: (v: boolean) => void
  /** tipe geofence yang ada di peta */
  gfTypes: readonly GfType[]
  /** tab Rute: garis rute tergambar */
  showRoute: boolean
  className?: string
}) {
  const [open, setOpen] = useStored('fms:site-map-panel', false)
  // tersembunyi: strip tipis tegak di tepi kiri peta, peta dapat hampir seluruh lebar
  if (!open)
    return (
      <div className={cn('flex w-9 shrink-0 border-r border-line bg-surface-1', className)}>
        <button
          type="button"
          aria-expanded={false}
          aria-label={tr('Tampilan peta')}
          title={tr('Tampilkan pilihan tampilan peta')}
          onClick={() => setOpen(true)}
          className="flex w-full flex-col items-center gap-2 py-3 text-label font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-line"
        >
          <Layers className="size-4 shrink-0" aria-hidden />
          <span aria-hidden className="[writing-mode:vertical-rl]">
            {tr('Tampilan peta')}
          </span>
        </button>
      </div>
    )
  return (
    <aside
      id="site-map-panel"
      aria-label={tr('Tampilan peta')}
      className={cn('flex w-60 shrink-0 flex-col border-r border-line bg-surface-1', className)}
    >
      <div className="flex items-center gap-2 border-b border-line-subtle py-1.5 pr-1 pl-3">
        <Layers className="size-4 text-ink-2" aria-hidden />
        <p className="flex-1 text-label font-semibold text-ink-2">{tr('Tampilan peta')}</p>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-expanded
          aria-controls="site-map-panel"
          aria-label={tr('Sembunyikan tampilan peta')}
          title={tr('Sembunyikan')}
          onClick={() => setOpen(false)}
        >
          <PanelLeftClose />
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto p-2">
        <fieldset>
          {/* float: legend tetap di dalam kotak, bukan di garis tepi fieldset */}
          <legend className="float-left w-full px-1 pb-1 text-label font-medium text-ink-3">
            {tr('Lapisan peta')}
          </legend>
          <LayerSwitch
            id="layer-sta"
            label={tr('Patok STA')}
            hint={tr('Titik biru STA di road, mulai zoom 15')}
            swatch={SWATCH_STA}
            checked={showSta}
            onChange={onSta}
          />
          <LayerSwitch
            id="layer-signs"
            label={tr('Rambu')}
            hint={tr('Rambu road, mulai zoom 14,5')}
            swatch={SWATCH_SIGN}
            checked={showSigns}
            onChange={onSigns}
          />
          <LayerSwitch
            id="layer-design"
            label={tr('Desain pit')}
            hint={tr('Garis desain pit dari DXF, tinggi mulai zoom 16')}
            swatch={SWATCH_DESIGN}
            checked={showDesign}
            onChange={onDesign}
          />
        </fieldset>
        <p className="mt-2 border-t border-line-subtle px-1 pt-2 pb-1 text-label font-medium text-ink-3">
          {tr('Legenda')}
        </p>
        <ul className="grid gap-1 px-1 text-label text-ink-2">
          {gfTypes.map((t) => (
            <li key={t} className="flex items-center gap-2">
              <span aria-hidden className={cn('size-2.5 shrink-0 rounded-sign', GF_TYPE_DOT[t])} />
              {GF_TYPE_LABEL[t]}
            </li>
          ))}
          <li className="flex items-center gap-2">
            <LineSwatch fill="bg-info" edge="ring-road-casing" />
            {tr('Road')}
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-gf-intersection ring-1 ring-bg" />
            {tr('Persimpangan')}
          </li>
          <li className="flex items-center gap-2">
            <Hexagon aria-hidden className="size-3 shrink-0 fill-gf-waypoint text-gf-waypoint" />
            {tr('Way point')}
          </li>
          {inactiveRoads ? (
            <li className="flex items-center gap-2">
              <span aria-hidden className="w-4 shrink-0 border-t-2 border-dashed border-ink-3" />
              {tr('Road nonaktif')}
            </li>
          ) : null}
          {showRoute ? (
            <li className="flex items-center gap-2">
              <LineSwatch fill="bg-accent" edge="ring-bg" />
              {tr('Rute')}
            </li>
          ) : null}
          <li className="flex items-center gap-2">
            <LineSwatch fill="bg-map-select" edge="ring-map-select-casing" />
            {tr('Terpilih (berdenyut)')}
          </li>
        </ul>
      </div>
    </aside>
  )
}

function LayerSwitch({
  id,
  label,
  hint,
  swatch,
  checked,
  onChange,
}: {
  id: string
  label: string
  hint: string
  swatch: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="clear-left flex items-center justify-between gap-2 rounded-control px-1 py-1 hover:bg-surface-2">
      <span className={cn('flex w-4 justify-center', !checked && 'opacity-40')}>{swatch}</span>
      <label htmlFor={id} title={hint} className="flex-1 cursor-pointer text-dense text-ink">
        {label}
      </label>
      <Switch id={id} size="sm" checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

/**
 * Tombol "Jejak hauler" di atas peta Site Editor: klik membuka menu kecil (sakelar, periode, fleet).
 * Menu tertutup sendiri saat klik di luar, jadi tidak menghalangi peta; garis tetap tampil selama sakelar on.
 */
export function TrailButton({
  hours,
  fleetId,
  onHours,
  onFleet,
  query,
  className,
}: TrailControl & { className?: string }) {
  const fleets = useFleets()
  // periode terakhir diingat supaya sakelar on lagi kembali ke pilihan sebelumnya
  const [period, setPeriod] = useState<Period>(8)
  const on = hours > 0
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          aria-label={tr('Jejak hauler')}
          title={tr('Jejak hauler, tebal = sering dilewati')}
          className={cn('shadow-sm', on && 'border-accent-line text-accent-text', className)}
        >
          <Footprints />
          {/* layar sempit: ikon saja, supaya tidak menutupi toolbar gambar di kiri atas */}
          <span className="hidden min-[1500px]:inline">{tr('Jejak hauler')}</span>
          {on ? (
            <span className="hidden text-label text-ink-2 min-[1500px]:inline">{periodLabel(hours)}</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-2">
        <LayerSwitch
          id="layer-trail"
          label={tr('Tampilkan jejak hauler')}
          hint={tr('Jejak hauler, tebal = sering dilewati')}
          swatch={SWATCH_TRAIL}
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
                  const h = Number(e.target.value) as Period
                  setPeriod(h)
                  onHours(h)
                }}
                className={SELECT}
              >
                {PERIODS.map((v) => (
                  <option key={v} value={v}>
                    {periodLabel(v)}
                  </option>
                ))}
              </select>
              <select
                aria-label={tr('Fleet')}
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
            {hours > 24 ? (
              <p className="mt-1 text-label text-ink-3">
                {tr('Periode panjang digambar lebih kasar supaya cepat dimuat')}
              </p>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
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
    return <p className="mt-1.5 text-label text-ink-3">{tr('Belum ada jejak di periode ini')}</p>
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

export type TrailHover = {
  n: number
  nu: number
  /** maks 6 unit tersering, dipisah koma */
  units: string
  /** lintasan tiap unit di `units`, dipisah koma */
  unitN: string
  /** id fleet, dipisah koma */
  fleets: string
  level: 'busy' | 'medium' | 'quiet'
  /** jalan di bawah kursor, kosong kalau di luar road */
  road: string
  roadName: string
  speedKmh: number | null
  /** jalur yang ikut disorot: panjang (m) dan jumlah ruas */
  pathM: number
  pathSegs: number
  x: number
  y: number
  w: number
  h: number
}

/** Store terpisah supaya gerak mouse cuma me-render tooltip ini, bukan seluruh Site Editor. */
const useTrailHover = create<{ hover: TrailHover | null }>(() => ({ hover: null }))
export const setTrailHover = (hover: TrailHover | null) => useTrailHover.setState({ hover })

const HOVER_W = 320
const LEVEL: Record<TrailHover['level'], { label: string; cls: string }> = localized({
  busy: { label: 'Ramai', cls: 'border-accent-line/60 bg-accent/15 text-accent-text' },
  medium: { label: 'Sedang', cls: 'border-line bg-surface-3 text-ink' },
  quiet: { label: 'Sepi', cls: 'border-line bg-surface-2 text-ink-2' },
})

/** Tooltip saat kursor di atas jejak: jalan, keramaian, jalur yang disorot, unit terbanyak lewat, fleet. */
export function TrailHoverCard() {
  const hover = useTrailHover((s) => s.hover)
  const fleets = useFleets()
  const names = useMemo(() => new Map((fleets.data ?? []).map((f) => [f.id, f.name])), [fleets.data])
  if (!hover?.units) return null
  const units = hover.units.split(',')
  const counts = hover.unitN.split(',').map(Number)
  const top = Math.max(1, ...counts.filter(Number.isFinite))
  const more = hover.nu - units.length
  const fleetNames = hover.fleets
    ? hover.fleets
        .split(',')
        .map((id) => names.get(id) ?? id)
        .join(', ')
    : ''
  const level = LEVEL[hover.level]
  // dekat tepi kanan: tooltip pindah ke kiri kursor; tinggi kira-kira supaya tidak keluar bawah
  const side = hover.x + 20 + HOVER_W > hover.w ? { right: hover.w - hover.x + 20 } : { left: hover.x + 20 }
  const estH = 190 + units.length * 22
  const topPx = Math.min(Math.max(8, hover.y - 24), Math.max(8, hover.h - estH - 8))
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 flex flex-col rounded-float border border-line bg-surface-1 text-ink shadow-float"
      style={{ ...side, top: topPx, width: HOVER_W }}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2.5">
        <div className="min-w-0">
          <p className="text-label font-medium tracking-wide text-ink-3 uppercase">{tr('Jejak hauler')}</p>
          {hover.road ? (
            <p className="truncate text-ui font-semibold">
              {hover.road}
              {hover.roadName ? <span className="font-normal text-ink-2"> {hover.roadName}</span> : null}
            </p>
          ) : (
            <p className="text-ui font-semibold">{tr('Di luar road')}</p>
          )}
          {hover.speedKmh != null ? (
            <p className="tabular text-label text-ink-2">
              {tr('Batas {0} km/jam', fmtNumber(hover.speedKmh))}
            </p>
          ) : null}
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 text-label leading-[normal] font-medium',
            level.cls,
          )}
        >
          {level.label}
        </span>
      </div>

      <dl className="tabular grid grid-cols-3 border-y border-line">
        <Stat label={tr('lintasan')} value={fmtNumber(hover.n)} />
        <Stat label={tr('unit lewat')} value={fmtNumber(hover.nu)} />
        <Stat label={tr('jalur disorot')} value={fmtDistance(hover.pathM)} />
      </dl>

      <div className="flex flex-col gap-1.5 px-4 py-3">
        <p className="text-label text-ink-3">{tr('Unit terbanyak lewat')}</p>
        <ul className="flex flex-col gap-1">
          {units.map((u, i) => {
            const c = counts[i] ?? 0
            return (
              <li key={u} className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-2 text-dense">
                <span className="font-semibold">{u}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${(c / top) * 100}%` }}
                  />
                </span>
                <span className="tabular text-right text-ink-2">{tr('{0}x', fmtNumber(c))}</span>
              </li>
            )
          })}
        </ul>
        {more > 0 ? <p className="text-label text-ink-2">{tr('+{0} unit lain', more)}</p> : null}
      </div>

      {/* nama fleet sudah memuat kata "Fleet" (mis. Fleet EX-01) */}
      {fleetNames ? (
        <p className="border-t border-line px-4 py-2.5 text-label text-ink-2">{fleetNames}</p>
      ) : null}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-line px-4 py-2.5 not-first:border-l">
      <dd className="text-section font-semibold text-ink">{value}</dd>
      <dt className="text-label text-ink-3">{label}</dt>
    </div>
  )
}

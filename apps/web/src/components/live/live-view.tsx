'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { unitIconKind } from '@/components/map/icons'
import type { MapApi, UnitStack } from '@/components/map/site-map'
import { SiteMap } from '@/components/map/site-map'
import type { LayerGroup } from '@/components/map/style'
import { ErrorState, Skeleton } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import { useLive, useUnits } from '@/lib/live/store'
import {
  useDelayCodes,
  useFleets,
  useGeofences,
  useReasonNames,
  useRoads,
  useSiteMeta,
  useUnitsMaster,
} from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { EventFeed, FeedToaster } from './event-feed'
import { FleetPanel, UnitRow } from './fleet-panel'
import { KpiStrip } from './kpi-strip'
import { MapControls } from './map-controls'
import { UnitDetail } from './unit-detail'
import type { EditAccess } from './unit-edit'
import { setUnitHover, UnitHoverCard } from './unit-hover'

const DEFAULT_LAYERS: Record<LayerGroup, boolean> = {
  geofences: true,
  roads: true,
  km: true,
  contours: true,
  benches: true,
  cameras: true,
  trail: true,
  sta: true,
  signs: true,
  design: true,
  areaLabels: true,
}

/** Tersambung tapi belum ada unit: worker masih mengejar data sejak awal shift dan belum mengirim posisi. */
function WarmupNotice() {
  const live = useLive((s) => s.connection === 'live')
  // berhenti di kunci pertama: tidak membuat array 302 id tiap update
  const empty = useUnits((s) => {
    for (const _ in s.units) return false
    return true
  })
  if (!live || !empty) return null
  return (
    <div
      role="status"
      className="absolute top-3 left-1/2 -translate-x-1/2 rounded-control border border-line bg-surface-1/95 px-3 py-2 text-dense text-ink shadow-float"
    >
      {tr('Menyiapkan data live sejak awal shift. Unit muncul dalam beberapa menit.')}
    </div>
  )
}

export function LiveView({
  initialUnit,
  canUnits,
  split,
  access,
}: {
  initialUnit: string | null
  canUnits: boolean
  /** site punya hauling internal dan external: KPI ditulis total diangkut */
  split: boolean
  access: EditAccess
}) {
  const meta = useSiteMeta()
  const units = useUnitsMaster()
  const fleets = useFleets()
  const geofences = useGeofences()
  const roads = useRoads()
  const delayCodes = useDelayCodes()
  const reasons = useReasonNames()
  const selected = useLive((s) => s.selectedUnitId)
  const select = useLive((s) => s.select)
  const [layers, setLayers] = useState(DEFAULT_LAYERS)
  const [fleetOpen, setFleetOpen] = useState(true)
  const [feedOpen, setFeedOpen] = useState(true)
  const [stack, setStack] = useState<UnitStack | null>(null)
  const api = useRef<MapApi | null>(null)

  const iconOf = useMemo(
    () => Object.fromEntries((units.data ?? []).map((u) => [u.id, unitIconKind(u.icon, u.cls)])),
    [units.data],
  )
  const gfName = useCallback(
    (id: string) => {
      const f = geofences.data?.features.find((x) => x.properties?.id === id)
      return (f?.properties?.name as string | undefined) ?? id
    },
    [geofences.data],
  )
  const gfType = useCallback(
    (id: string) =>
      geofences.data?.features.find((x) => x.properties?.id === id)?.properties?.type as string | undefined,
    [geofences.data],
  )

  // `?unit=ID` (dari peta mini halaman detail): pilih unit itu dan ikuti
  // biome-ignore lint/correctness/useExhaustiveDependencies: cuma sekali saat halaman dibuka
  useEffect(() => {
    if (initialUnit) select(initialUnit, true)
  }, [])

  // pintasan: "/" cari unit, Esc tutup panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (e.key === '/' && !typing) {
        e.preventDefault()
        setFleetOpen(true)
        requestAnimationFrame(() => document.getElementById('unit-search')?.focus())
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        // Esc yang menutup dialog tidak ikut menutup panel unit
        setStack(null)
        select(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [select])

  if (failed(meta) || failed(units) || failed(fleets)) {
    return (
      <div className="p-6">
        <ErrorState
          message={tr(
            'Data peta atau daftar unit tidak bisa dimuat. Cek koneksi ke server lalu muat ulang halaman.',
          )}
          onRetry={() => {
            void meta.refetch()
            void units.refetch()
            void fleets.refetch()
          }}
        />
      </div>
    )
  }

  return (
    <div
      className={`relative h-full min-h-[600px] overflow-hidden bg-bg [&_.maplibregl-ctrl-bottom-right]:bottom-[88px]! [&_.maplibregl-ctrl-bottom-right]:transition-[right] ${
        selected || feedOpen
          ? '[&_.maplibregl-ctrl-bottom-right]:right-[384px]!'
          : '[&_.maplibregl-ctrl-bottom-right]:right-3!'
      }`}
    >
      {meta.data ? (
        <SiteMap
          className="absolute inset-0"
          meta={meta.data}
          padding={{
            top: 24,
            right: selected || feedOpen ? 384 : 24,
            bottom: 100,
            left: fleetOpen ? 344 : 24,
          }}
          geofences={geofences.data ?? null}
          roads={roads.data ?? null}
          iconOf={iconOf}
          layers={layers}
          onStack={setStack}
          onHover={setUnitHover}
          onReady={(a) => {
            api.current = a
          }}
        />
      ) : (
        <Skeleton className="absolute inset-0 rounded-none" />
      )}

      <WarmupNotice />

      {/* panel Armada */}
      <div className="pointer-events-none absolute top-3 bottom-[88px] left-3 flex">
        {fleetOpen ? (
          <div className="pointer-events-auto w-[320px]">
            {units.data && fleets.data ? (
              <FleetPanel units={units.data} fleets={fleets.data} onCollapse={() => setFleetOpen(false)} />
            ) : (
              <Skeleton className="h-full rounded-float" />
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setFleetOpen(true)}
            className="pointer-events-auto flex h-9 items-center gap-1 self-start rounded-control border border-line bg-surface-1/95 px-3 text-dense text-ink shadow-float hover:bg-surface-2"
          >
            {tr('Armada')} <ChevronRight className="size-4" aria-hidden />
          </button>
        )}
      </div>

      {/* panel kanan: detail unit, feed kejadian, atau pil ciutan */}
      {selected ? (
        <aside className="absolute top-3 right-3 bottom-[88px] w-[360px] overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float">
          <UnitDetail
            key={selected}
            unitId={selected}
            master={units.data?.find((u) => u.id === selected)}
            delayCodes={delayCodes.data ?? []}
            canUnits={canUnits}
            access={access}
          />
        </aside>
      ) : feedOpen ? (
        <aside className="absolute top-3 right-3 bottom-[88px] w-[360px] overflow-hidden rounded-float border border-line bg-surface-1/95 shadow-float">
          <EventFeed geofenceName={gfName} geofenceType={gfType} onCollapse={() => setFeedOpen(false)} />
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setFeedOpen(true)}
          className="absolute top-3 right-3 flex h-9 items-center gap-1 rounded-control border border-line bg-surface-1/95 px-3 text-dense text-ink shadow-float hover:bg-surface-2"
        >
          <ChevronLeft className="size-4" aria-hidden /> {tr('Kejadian terbaru')}
        </button>
      )}

      {/* info singkat saat kursor di atas unit */}
      <UnitHoverCard hidden={!!stack} />

      {/* pilih unit kalau klik kena beberapa unit yang bertumpuk */}
      {stack && (
        <div
          role="dialog"
          aria-label={tr('{0} unit di titik ini', stack.ids.length)}
          className="absolute z-10 w-[260px] overflow-hidden rounded-float border border-line bg-surface-1 shadow-float"
          style={{ left: Math.max(12, stack.x - 130), top: Math.max(12, stack.y + 18) }}
        >
          <p className="border-b border-line px-3 py-2 text-dense font-semibold text-ink">
            {tr('{0} unit di titik ini', stack.ids.length)}
          </p>
          <ul className="max-h-[240px] overflow-y-auto py-1">
            {stack.ids.map((id) => (
              <UnitRow
                key={id}
                id={id}
                selected={id === selected}
                reasons={reasons}
                onSelect={(u) => {
                  select(u)
                  setStack(null)
                }}
              />
            ))}
          </ul>
        </div>
      )}

      {/* toast kejadian baru saat feed diciutkan */}
      <FeedToaster enabled={!feedOpen && !selected} geofenceName={gfName} geofenceType={gfType} />

      {/* kontrol peta */}
      <div className={`absolute bottom-[88px] ${fleetOpen ? 'left-[344px]' : 'left-3'}`}>
        <MapControls
          layers={layers}
          onToggle={(g, v) => setLayers((l) => ({ ...l, [g]: v }))}
          onFit={() => api.current?.fitSite()}
        />
      </div>

      {/* strip KPI */}
      <div className="absolute right-3 bottom-3 left-3">
        <KpiStrip split={split} />
      </div>
    </div>
  )
}

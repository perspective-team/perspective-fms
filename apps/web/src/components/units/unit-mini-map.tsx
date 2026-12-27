'use client'

import type { UnitStatus } from '@fms/shared'
import type { FeatureCollection } from 'geojson'
import { useEffect, useMemo, useState } from 'react'
import { iconId, unitIconKind } from '@/components/map/icons'
import { PointsMap } from '@/components/map/points-map'
import { SiteLink as Link } from '@/components/site-link'
import { Skeleton } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import { type UnitState, useUnits } from '@/lib/live/store'
import { useSiteMeta, useUnitsMaster } from '@/lib/queries'

type View = { lat: number; lon: number; hdg: number; st: UnitStatus; ld: boolean }

/** ~4 m di sekitar khatulistiwa (site di Kaltim) */
const MIN_DEG = 0.00004

const near = (a: View, b: UnitState) => Math.abs(a.lat - b.lat) < MIN_DEG && Math.abs(a.lon - b.lon) < MIN_DEG

/**
 * Peta kecil posisi satu unit dengan ikon yang sama seperti Site Monitor (jenis alat + status + muatan).
 * Cuma render ulang kalau unit bergeser lebih dari ~4 m atau status/muatannya berubah (unit diam = tidak ada render).
 */
export function UnitMiniMap({ unitId }: { unitId: string }) {
  const meta = useSiteMeta()
  const m = useUnitsMaster().data?.find((x) => x.id === unitId)
  const kind = unitIconKind(m?.icon, m?.cls ?? 'light_vehicle')
  const [view, setView] = useState<View | undefined>()
  // geser di bawah ~4 m (noise GPS unit diam) diabaikan, heading ikut diperbarui hanya saat bergeser.
  // Posisi awal dibaca di effect (bukan useState) supaya HTML server dan klien sama saat hidrasi.
  useEffect(() => {
    const apply = (u: UnitState | undefined) => {
      if (!u) return
      setView((v) =>
        v && near(v, u) && v.st === u.st && v.ld === u.ld
          ? v
          : { lat: u.lat, lon: u.lon, hdg: v && near(v, u) ? v.hdg : u.hdg, st: u.st, ld: u.ld },
      )
    }
    apply(useUnits.getState().units[unitId])
    return useUnits.subscribe((s) => apply(s.units[unitId]))
  }, [unitId])
  const points = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: view
        ? [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [view.lon, view.lat] },
              properties: {
                icon: iconId(kind, view.st, kind.startsWith('dump_truck') ? view.ld : true),
                hdg: view.hdg,
              },
            },
          ]
        : [],
    }),
    [view, kind],
  )
  const focus = useMemo(() => (view ? { lat: view.lat, lon: view.lon } : undefined), [view])

  return (
    <Link
      href={`/live?unit=${unitId}`}
      aria-label={tr('Buka {0} di Site Monitor', unitId)}
      className="relative block aspect-video shrink-0 overflow-hidden rounded-control border border-line bg-surface-2 hover:border-accent-line/60 focus-visible:outline-2 focus-visible:outline-accent-line"
    >
      {!meta.data ? (
        <Skeleton className="absolute inset-0 rounded-none" />
      ) : (
        <PointsMap meta={meta.data} points={points} focus={focus} interactive={false} className="size-full" />
      )}
      {!view ? (
        <span className="absolute inset-x-0 bottom-0 bg-surface-1 px-3 py-2 text-dense text-ink-2">
          {tr('Posisi unit belum ada')}
        </span>
      ) : null}
    </Link>
  )
}

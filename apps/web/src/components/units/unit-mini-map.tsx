'use client'

import type { FeatureCollection } from 'geojson'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { PointsMap } from '@/components/map/points-map'
import { Skeleton } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import { useUnits } from '@/lib/live/store'
import { useSiteMeta } from '@/lib/queries'

type Pos = { lat: number; lon: number }

/** ~4 m di sekitar khatulistiwa (site di Kaltim) */
const MIN_DEG = 0.00004

const posOf = (u: { lat: number; lon: number } | undefined): Pos | undefined =>
  u ? { lat: u.lat, lon: u.lon } : undefined

const near = (a: Pos, b: Pos) => Math.abs(a.lat - b.lat) < MIN_DEG && Math.abs(a.lon - b.lon) < MIN_DEG

/** Peta kecil posisi satu unit. Cuma render ulang kalau lat/lon unit berubah (unit diam = tidak ada render). */
export function UnitMiniMap({ unitId }: { unitId: string }) {
  const meta = useSiteMeta()
  const [pos, setPos] = useState<Pos | undefined>()
  // langganan posisi saja; geser di bawah ~4 m (noise GPS unit diam) diabaikan supaya peta tidak render ulang.
  // Posisi awal dibaca di effect (bukan useState) supaya HTML server dan klien sama saat hidrasi.
  useEffect(() => {
    const apply = (u: Pos | undefined) => {
      const next = posOf(u)
      if (next) setPos((p) => (p && near(p, next) ? p : next))
    }
    apply(useUnits.getState().units[unitId])
    return useUnits.subscribe((s) => apply(s.units[unitId]))
  }, [unitId])
  const points = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: pos
        ? [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] },
              properties: { severity: 'unit' },
            },
          ]
        : [],
    }),
    [pos],
  )

  return (
    <Link
      href={`/live?unit=${unitId}`}
      aria-label={tr('Buka {0} di Peta Live', unitId)}
      className="relative block aspect-video overflow-hidden rounded-control border border-line bg-surface-2 hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-accent"
    >
      {!meta.data ? (
        <Skeleton className="absolute inset-0 rounded-none" />
      ) : (
        <PointsMap meta={meta.data} points={points} focus={pos} interactive={false} className="size-full" />
      )}
      {!pos ? (
        <span className="absolute inset-x-0 bottom-0 bg-surface-1 px-3 py-2 text-dense text-ink-2">
          {tr('Posisi unit belum ada')}
        </span>
      ) : null}
    </Link>
  )
}

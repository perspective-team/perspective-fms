'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { tr } from '@/lib/i18n'
import { useSiteMap } from '@/lib/queries'
import { useTheme } from '@/lib/theme'
import { readThemeColors } from '@/lib/theme-colors'
import { registerImages } from './icons'
import { useSiteMapSync } from './site-map-layers'
import { buildStyle, type SiteMetaLite } from './style'

const KEEP = new Set([
  'background',
  'basemap',
  'bench-crest',
  'dump-crest',
  'design-line',
  'road-casing',
  'road-fill',
  'road-name',
  'km-post',
  'place-label',
])

/** Peta statis kecil untuk menampilkan titik kejadian (mis. overspeed per tingkat). */
export function PointsMap({
  meta,
  points,
  className,
  focus,
  interactive = true,
}: {
  meta: SiteMetaLite
  points: FeatureCollection
  className?: string
  /** pusatkan peta di titik ini (zoom 15) tiap kali berubah */
  focus?: { lon: number; lat: number }
  interactive?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const site = useSiteMap()
  const siteRef = useSiteMapSync(map, ready, site.data, theme, meta)

  // biome-ignore lint/correctness/useExhaustiveDependencies: peta dibuat sekali per halaman (dan saat tema berganti)
  useEffect(() => {
    if (!ref.current) return
    let disposed = false
    void import('maplibre-gl').then(({ Map: Ctor }) => {
      if (disposed || !ref.current) return
      const c = readThemeColors()
      const style = buildStyle(meta, c, theme, false, 12, siteRef.current)
      style.layers = style.layers.filter((l) => KEEP.has(l.id))
      style.sources.points = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      style.layers.push({
        id: 'points',
        type: 'circle',
        source: 'points',
        // titik ber-`icon` (ikon unit dari icons.ts) digambar layer simbol di bawah
        filter: ['!', ['has', 'icon']],
        paint: {
          'circle-radius': ['match', ['get', 'severity'], 'critical', 8, 'major', 6.5, 'unit', 7, 5],
          'circle-color': [
            'match',
            ['get', 'severity'],
            'critical',
            c['st-breakdown'],
            'major',
            c['sev-serious'],
            'unit',
            c.accent,
            c['st-delay'],
          ],
          'circle-stroke-color': c.bg,
          'circle-stroke-width': 1.5,
          'circle-opacity': 0.9,
        },
      })
      style.layers.push({
        id: 'points-icon',
        type: 'symbol',
        source: 'points',
        filter: ['has', 'icon'],
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-size': 0.85,
          'icon-rotate': ['coalesce', ['get', 'hdg'], 0],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
        },
      })
      const m = new Ctor({
        container: ref.current,
        style,
        attributionControl: false,
        interactive,
        bounds: [meta.bounds[0], meta.bounds[1], meta.bounds[2], meta.bounds[3]],
        fitBoundsOptions: { padding: 20 },
      })
      m.once('style.load', () => registerImages(m, c))
      m.on('load', () => setReady(true))
      map.current = m
    })
    return () => {
      disposed = true
      map.current?.remove()
      map.current = null
      setReady(false)
    }
  }, [theme])

  useEffect(() => {
    if (ready) (map.current?.getSource('points') as GeoJSONSource | undefined)?.setData(points)
  }, [points, ready])

  const fLon = focus?.lon
  const fLat = focus?.lat
  useEffect(() => {
    if (ready && fLon != null && fLat != null) map.current?.jumpTo({ center: [fLon, fLat], zoom: 15 })
  }, [fLon, fLat, ready])

  return <div ref={ref} className={className} role="img" aria-label={tr('Peta titik kejadian')} />
}

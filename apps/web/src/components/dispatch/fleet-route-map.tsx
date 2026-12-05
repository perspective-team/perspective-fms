'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, LngLatBoundsLike, Map as MlMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { useSiteMapSync } from '@/components/map/site-map-layers'
import { buildStyle } from '@/components/map/style'
import { tr } from '@/lib/i18n'
import { useSiteMap, useSiteMeta } from '@/lib/queries'
import { useTheme } from '@/lib/theme'
import { readThemeColors } from '@/lib/theme-colors'

const KEEP = new Set([
  'background',
  'basemap',
  'bench-crest',
  'dump-crest',
  'design-line',
  'road-casing',
  'road-fill',
  'road-name',
])

type Line = [number, number][]
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const lineFc = (coords: Line | null): FeatureCollection =>
  coords && coords.length > 1
    ? {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } },
        ],
      }
    : EMPTY

function pointsFc(load: [number, number] | null, dump: [number, number] | null): FeatureCollection {
  const f: FeatureCollection['features'] = []
  if (load)
    f.push({ type: 'Feature', properties: { kind: 'load' }, geometry: { type: 'Point', coordinates: load } })
  if (dump)
    f.push({ type: 'Feature', properties: { kind: 'dump' }, geometry: { type: 'Point', coordinates: dump } })
  return { type: 'FeatureCollection', features: f }
}

/** Pratinjau rute fleet di editor: angkut (garis tebal aksen), kembali (putus-putus), titik muat dan buang. */
export function FleetRouteMap({
  haul,
  ret,
  className,
}: {
  haul: Line | null
  ret: Line | null
  className?: string
}) {
  const meta = useSiteMeta()
  const ref = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const site = useSiteMap()
  const siteRef = useSiteMapSync(map, ready, site.data, theme, meta.data)

  // peta dibuat ulang saat data peta siap atau tema berganti
  // biome-ignore lint/correctness/useExhaustiveDependencies: siteRef dibaca saat dibuat, perubahan lewat useSiteMapSync
  useEffect(() => {
    if (!ref.current || !meta.data) return
    const m0 = meta.data
    let disposed = false
    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    void import('maplibre-gl').then(({ Map: Ctor }) => {
      if (disposed || !ref.current) return
      const c = readThemeColors()
      const style = buildStyle(m0, c, theme, false, 12, siteRef.current)
      style.layers = style.layers.filter((l) => KEEP.has(l.id))
      style.sources.haul = { type: 'geojson', data: EMPTY }
      style.sources.ret = { type: 'geojson', data: EMPTY }
      style.sources.ends = { type: 'geojson', data: EMPTY }
      style.layers.push(
        {
          id: 'ret',
          type: 'line',
          source: 'ret',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            // offset searah perjalanan masing-masing: angkut dan kembali tampil di sisi jalan berlawanan
            'line-color': c.ink,
            'line-width': 2.5,
            'line-dasharray': [2, 1.5],
            'line-offset': 4,
          },
        },
        {
          id: 'haul',
          type: 'line',
          source: 'haul',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.accent, 'line-width': 4, 'line-offset': 3 },
        },
        {
          id: 'ends',
          type: 'circle',
          source: 'ends',
          paint: {
            'circle-radius': 7,
            'circle-color': ['match', ['get', 'kind'], 'load', c['gf-loading'], c['gf-dumping']],
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 2,
          },
        },
      )
      const m = new Ctor({
        container: ref.current,
        style,
        attributionControl: false,
        bounds: [m0.bounds[0], m0.bounds[1], m0.bounds[2], m0.bounds[3]],
        fitBoundsOptions: { padding: 24 },
      })
      m.on('load', () => setReady(true))
      map.current = m
      // panel samping masih beranimasi saat peta dibuat: ukur ulang setelah animasi selesai
      resizeTimer = setTimeout(() => m.resize(), 450)
    })
    return () => {
      disposed = true
      if (resizeTimer) clearTimeout(resizeTimer)
      map.current?.remove()
      map.current = null
      setReady(false)
    }
  }, [meta.data, theme])

  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    ;(m.getSource('haul') as GeoJSONSource | undefined)?.setData(lineFc(haul))
    ;(m.getSource('ret') as GeoJSONSource | undefined)?.setData(lineFc(ret))
    const load = haul?.[0] ?? null
    const dump = haul?.[haul.length - 1] ?? null
    ;(m.getSource('ends') as GeoJSONSource | undefined)?.setData(pointsFc(load, dump))
    const all = [...(haul ?? []), ...(ret ?? [])]
    if (all.length > 1) {
      let [w, s, e, n] = [all[0]?.[0] ?? 0, all[0]?.[1] ?? 0, all[0]?.[0] ?? 0, all[0]?.[1] ?? 0]
      for (const [lon, lat] of all) {
        w = Math.min(w, lon)
        e = Math.max(e, lon)
        s = Math.min(s, lat)
        n = Math.max(n, lat)
      }
      m.fitBounds([w, s, e, n] as LngLatBoundsLike, { padding: 32, duration: 0, maxZoom: 16 })
    }
  }, [haul, ret, ready])

  return (
    <div
      ref={ref}
      className={className}
      role="img"
      aria-label={tr('Pratinjau rute: garis tebal angkut, garis putus-putus kembali')}
    />
  )
}

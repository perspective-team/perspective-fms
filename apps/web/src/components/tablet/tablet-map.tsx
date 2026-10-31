'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { iconId, registerImages } from '@/components/map/icons'
import { buildStyle, type MapTheme, type SiteMetaLite } from '@/components/map/style'
import { displayPos, useUnits } from '@/lib/live/store'
import { readThemeColors } from '@/lib/theme-colors'

/** Jenis ikon dari kode unit (konvensi kode armada site). */
export function iconKindFor(id: string): string {
  if (id.startsWith('DT-1')) return 'dump_truck_large'
  if (id.startsWith('DT-2')) return 'dump_truck_mid'
  if (id.startsWith('DT-3')) return 'dump_truck_onroad'
  if (id.startsWith('EX')) return 'excavator'
  if (id.startsWith('DZ')) return 'dozer'
  if (id.startsWith('GR')) return 'grader'
  if (id.startsWith('WT')) return 'water_truck'
  if (id.startsWith('FT')) return 'fuel_truck'
  return 'light_vehicle'
}

const KEEP_LAYERS = new Set([
  'background',
  'basemap',
  'contour-index',
  'layout-fill',
  'bench-crest',
  'dump-crest',
  'boundary',
  'gf-fill',
  'gf-restricted-hatch',
  'gf-line',
  'gf-line-dashed',
  'road-casing',
  'road-fill',
  'road-sign',
  'zone-sign',
  'km-post',
  'place-label',
])

type Props = {
  meta: SiteMetaLite
  theme: MapTheme
  unitId: string
  geofences: FeatureCollection | null
  route: LineString | null
  courseUp: boolean
}

/** Peta navigasi tablet. Kamera mengikuti unit sendiri (course-up atau north-up), update 30x/detik. */
export function TabletMap({ meta, theme, unitId, geofences, route, courseUp }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const courseRef = useRef(courseUp)
  courseRef.current = courseUp
  const [ready, setReady] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: peta dibuat ulang hanya saat tema/unit berganti
  useEffect(() => {
    if (!ref.current) return
    let disposed = false
    let raf = 0
    let map: MlMap | null = null
    void import('maplibre-gl').then(({ Map: MlMapCtor }) => {
      if (disposed || !ref.current) return
      const colors = readThemeColors()
      const style = buildStyle(meta, colors, theme, false) // tablet: basemap 2048 px (ringan)
      style.layers = style.layers.filter((l) => KEEP_LAYERS.has(l.id))
      style.sources.route = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      style.sources.units = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      const routeLayers: LayerSpecification[] = [
        {
          id: 'route-casing',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': colors['road-casing'], 'line-width': 14, 'line-opacity': 0.9 },
        },
        {
          id: 'route',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': colors.accent, 'line-width': 8 },
        },
        {
          id: 'route-end',
          type: 'circle',
          source: 'route',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 10,
            'circle-color': colors.accent,
            'circle-stroke-color': colors['road-casing'],
            'circle-stroke-width': 3,
          },
        },
        {
          id: 'units',
          type: 'symbol',
          source: 'units',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': ['case', ['get', 'me'], 1.15, 0.7],
            'icon-rotate': ['get', 'hdg'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'symbol-sort-key': ['case', ['get', 'me'], 2, 1],
          },
        },
      ]
      style.layers.push(...routeLayers)
      map = new MlMapCtor({
        container: ref.current,
        style,
        center: meta.center,
        zoom: 16.2,
        minZoom: 13.5,
        maxZoom: 18.5,
        attributionControl: false,
        fadeDuration: 0,
        interactive: true,
        pitchWithRotate: false,
      })
      mapRef.current = map
      map.once('style.load', () => map && registerImages(map, colors))
      map.on('load', () => {
        const m = map as MlMap
        setReady(true)
        let last = 0
        let bearing = 0
        const frame = (now: number) => {
          raf = requestAnimationFrame(frame)
          if (now - last < 33) return
          last = now
          const units = useUnits.getState().units
          const feats: Feature[] = []
          for (const u of Object.values(units)) {
            const p = displayPos(u.id, now)
            if (!p) continue
            const me = u.id === unitId
            const kind = iconKindFor(u.id)
            feats.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
              properties: {
                me,
                hdg: p.hdg,
                // unit lain abu-abu, unit sendiri berwarna status
                icon: iconId(kind, me ? u.st : 'standby', kind.startsWith('dump_truck') ? u.ld : true),
              },
            })
            if (me) {
              const target = courseRef.current ? p.hdg : 0
              const d = ((target - bearing + 540) % 360) - 180
              bearing = (bearing + d * 0.15 + 360) % 360
              m.jumpTo({
                center: [p.lon, p.lat],
                bearing,
                padding: { top: m.getContainer().clientHeight * 0.35, bottom: 0, left: 0, right: 0 },
              })
            }
          }
          ;(m.getSource('units') as GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: feats,
          })
        }
        raf = requestAnimationFrame(frame)
      })
    })
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      map?.remove()
      mapRef.current = null
      setReady(false)
    }
  }, [theme, unitId])

  // geofence & rute
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const apply = () => {
      if (geofences) (m.getSource('geofences') as GeoJSONSource | undefined)?.setData(geofences)
      const end = route?.coordinates[route.coordinates.length - 1]
      ;(m.getSource('route') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: route
          ? [
              { type: 'Feature', geometry: route, properties: {} },
              ...(end
                ? [
                    {
                      type: 'Feature' as const,
                      geometry: { type: 'Point' as const, coordinates: end },
                      properties: {},
                    },
                  ]
                : []),
            ]
          : [],
      })
    }
    apply()
  }, [geofences, route, ready])

  return <div ref={ref} className="h-full w-full" />
}

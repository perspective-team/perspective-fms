'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { iconId, registerImages } from '@/components/map/icons'
import { useSiteMapSync } from '@/components/map/site-map-layers'
import { buildStyle, type MapTheme, type SiteMetaLite } from '@/components/map/style'
import { anyTrackMoving, displayPos, useUnits } from '@/lib/live/store'
import { useTabletSiteMap } from '@/lib/queries'
import { readThemeColors } from '@/lib/theme-colors'
import { angleDelta, easeBearing, followTarget } from './camera'
import { useTablet } from './store'

/** Jenis ikon dari kode unit (konvensi kode armada site). */
export function iconKindFor(id: string): string {
  if (id.startsWith('DT-1')) return 'dump_truck_large'
  if (id.startsWith('DT-2')) return 'dump_truck_mid'
  if (id.startsWith('DT-3')) return 'dump_truck_onroad'
  if (id.startsWith('ADT') || id.startsWith('DTH')) return 'dump_truck_mid' // profil nikel (ADT 117, DTH 1113)
  if (id.startsWith('DTS')) return 'dump_truck_mid' // profil MBMA (DTS 481, DTSA 699)
  if (id.startsWith('EX')) return 'excavator'
  if (id.startsWith('DZ') || id.startsWith('BD ')) return 'dozer'
  if (id.startsWith('GR') || id.startsWith('MG ')) return 'grader'
  if (id.startsWith('WT')) return 'water_truck'
  if (id.startsWith('FT')) return 'fuel_truck'
  return 'light_vehicle'
}

// 20 fps: cukup halus di kabin, lebih ringan untuk tablet kelas menengah
const FRAME_MS = 1000 / 20
/**
 * Toleransi jadwal frame. Waktu rAF dibulatkan browser, jadi 3 frame layar 60 Hz kadang terbaca 49,9 ms dan
 * frame itu terlewat sampai 66,7 ms. Jarak gambar jadi acak 50/67 ms dan peta yang ikut unit terasa goyang.
 */
const FRAME_SLACK_MS = 4
/** lama kamera meluncur saat pindah ke unit lain atau kembali ke unit sendiri */
const GLIDE_MS = 900
/** satu siklus denyut cincin unit sendiri */
const PULSE_MS = 1200

const KEEP_LAYERS = new Set([
  'background',
  'basemap',
  'contour-index',
  'layout-fill',
  'bench-crest',
  'dump-crest',
  'boundary',
  'design-line',
  'gf-fill',
  'gf-restricted-hatch',
  'gf-line',
  'gf-line-dashed',
  'road-casing',
  'road-fill',
  'road-sign',
  'rp-sign',
  'rp-sign-label',
  'zone-sign',
  'km-post',
  'place-label',
])

type Props = {
  meta: SiteMetaLite
  theme: MapTheme
  unitId: string
  geofences: FeatureCollection | null
  /** ruas jalan dari DB (jalan baru Site Editor); null = file statis */
  roads?: FeatureCollection | null
  /** rambu dari Site Editor */
  signs?: FeatureCollection | null
  route: LineString | null
  courseUp: boolean
  /** unit lain yang dipencet operator: kamera ikut unit itu, null = unit sendiri */
  selectedId: string | null
  onSelect: (id: string | null) => void
}

/** Peta navigasi tablet. Kamera mengikuti unit sendiri (course-up atau north-up), update 30x/detik. */
export function TabletMap({
  meta,
  theme,
  unitId,
  geofences,
  roads,
  signs,
  route,
  courseUp,
  selectedId,
  onSelect,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const courseRef = useRef(courseUp)
  courseRef.current = courseUp
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const [ready, setReady] = useState(false)
  // kamera tablet mengikuti unit tanpa batas geser: batas kamera tidak dipasang di sini
  const site = useTabletSiteMap()
  const siteRef = useSiteMapSync(mapRef, ready, site.data, theme, meta)

  // biome-ignore lint/correctness/useExhaustiveDependencies: peta dibuat ulang hanya saat tema/unit berganti
  useEffect(() => {
    if (!ref.current) return
    let disposed = false
    let raf = 0
    let map: MlMap | null = null
    void import('maplibre-gl').then(({ Map: MlMapCtor }) => {
      if (disposed || !ref.current) return
      const colors = readThemeColors()
      const style = buildStyle(meta, colors, theme, false, 15, siteRef.current) // tablet: basemap 2048 px (ringan), unit teliti di zoom dekat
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
        // cincin cahaya berdenyut di bawah unit sendiri (opacity/radius diatur di loop frame, bukan render React)
        {
          id: 'me-glow',
          type: 'circle',
          source: 'units',
          filter: ['==', ['get', 'self'], true],
          paint: {
            'circle-radius': 26,
            'circle-color': colors.accent,
            'circle-opacity': 0.35,
            'circle-blur': 0.6,
            'circle-pitch-alignment': 'map',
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
      // jalur yang diambil tepat di atas jalan, di bawah rambu, KM, dan label supaya semuanya tetap terbaca
      const routeAt = style.layers.findIndex((l) => l.id === 'road-fill') + 1
      style.layers.splice(routeAt, 0, ...routeLayers.slice(0, 3))
      style.layers.push(...routeLayers.slice(3))
      map = new MlMapCtor({
        container: ref.current,
        style,
        center: meta.center,
        zoom: 16.2,
        minZoom: 13.5,
        maxZoom: 18.5,
        attributionControl: false,
        fadeDuration: 0,
        // layar tablet padat piksel: 1,5x sudah tajam, GPU jauh lebih ringan dari 2x atau 3x
        pixelRatio: Math.min(window.devicePixelRatio, 1.5),
        interactive: true,
        pitchWithRotate: false,
        // zoom berporos di unit yang diikuti (tengah peta + padding), bukan di jari, supaya kamera tidak perlu mengejar
        scrollZoom: { around: 'center' },
        touchZoomRotate: { around: 'center' },
      })
      mapRef.current = map
      map.once('style.load', () => map && registerImages(map, colors))
      map.on('load', () => {
        const m = map as MlMap
        setReady(true)
        // pencet unit lain: kotak 24 px di sekitar jari supaya ikon kecil tetap gampang kena
        m.on('click', (e) => {
          const r = 24
          const hit = m
            .queryRenderedFeatures(
              [
                [e.point.x - r, e.point.y - r],
                [e.point.x + r, e.point.y + r],
              ],
              { layers: ['units'] },
            )
            .find((f) => f.properties?.id && f.properties.id !== unitId)
          if (hit) onSelectRef.current(String(hit.properties.id))
        })
        let last = 0
        let bearing = 0
        // arah tujuan kamera (Ikut arah): ditahan saat diam dan saat heading cuma goyang (camera.ts)
        let target = 0
        let followed = ''
        // prefers-reduced-motion: cincin unit sendiri diam (nilai awal layer)
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
        let drawnVersion = -1
        let drawnCam = ''
        let drawnLive = true
        let cam = { lon: 0, lat: 0, bearing: -1 }
        // pindah unit (pencet unit lain / Kembali ke unit saya): kamera meluncur, bukan lompat
        let glide: { lon: number; lat: number; bearing: number; start: number } | null = null
        const frame = (now: number) => {
          raf = requestAnimationFrame(frame)
          const camId = selectedRef.current ?? unitId
          if (camId !== drawnCam && drawnCam && cam.bearing >= 0)
            glide = { lon: cam.lon, lat: cam.lat, bearing: cam.bearing, start: now }
          const gliding = glide != null && now - glide.start < GLIDE_MS
          if (!gliding) glide = null
          // saat meluncur gambar tiap frame layar (60 fps) supaya tidak patah, selain itu 20 fps
          if (!gliding && now - last < FRAME_MS - FRAME_SLACK_MS) return
          // jeda panjang (tab di latar): jangan lompat sekaligus
          const dt = Math.min(250, now - last)
          last = now
          // putus: posisi terakhir tetap digambar tapi abu-abu dan tanpa cincin, supaya tidak dikira live
          const live = useTablet.getState().connected
          if (still || !live) {
            if (live !== drawnLive) m.setPaintProperty('me-glow', 'circle-opacity', live ? 0.35 : 0)
          } else {
            // denyut ~1,2 s: terang-redup halus, ikut loop 20 fps
            const k = 0.5 + 0.5 * Math.sin((now / PULSE_MS) * 2 * Math.PI)
            m.setPaintProperty('me-glow', 'circle-opacity', 0.15 + 0.35 * k)
            m.setPaintProperty('me-glow', 'circle-radius', 22 + 8 * k)
          }
          const { units, version } = useUnits.getState()
          const hdg = displayPos(camId, now)?.hdg ?? 0
          if (!courseRef.current) {
            target = 0
            followed = ''
          } else if (followed !== camId) {
            // baru masuk Ikut arah atau pindah unit: langsung ambil arah unit itu
            target = hdg
            followed = camId
          } else target = followTarget(target, hdg, units[camId]?.spd ?? 0)
          const turning = Math.abs(angleDelta(bearing, target)) > 0.5
          // unit diam & kamera sudah di tempat: tidak ada yang perlu digambar ulang
          if (
            !anyTrackMoving(now) &&
            version === drawnVersion &&
            live === drawnLive &&
            !turning &&
            camId === drawnCam &&
            !gliding
          )
            return
          drawnLive = live
          drawnVersion = version
          drawnCam = camId
          const feats: Feature[] = []
          for (const u of Object.values(units)) {
            const p = displayPos(u.id, now)
            if (!p) continue
            // Operator cuma melihat unitnya sendiri (MoM 5 Des poin 4). Satu saringan di sini
            // mematikan seluruh jalur unit lain: tidak ada fitur lain yang tergambar, jadi pencet
            // unit lain tidak pernah kena, kartu unit lain tidak muncul, kamera tetap di unit sendiri.
            if (u.id !== unitId) continue
            const me = u.id === unitId
            const picked = u.id === camId
            const kind = iconKindFor(u.id)
            feats.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
              properties: {
                id: u.id,
                me: me || picked,
                self: me,
                hdg: p.hdg,
                // unit lain abu-abu, unit sendiri dan unit yang dipencet berwarna status
                icon: iconId(
                  kind,
                  !live ? 'offline' : me || picked ? u.st : 'standby',
                  kind.startsWith('dump_truck') ? u.ld : true,
                ),
              },
            })
            if (picked) {
              let { lon, lat } = p
              if (glide) {
                // posisi dan arah putar meluncur bersama dengan kurva yang sama
                const t = (now - glide.start) / GLIDE_MS
                const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2 // ease-in-out
                lon = glide.lon + (p.lon - glide.lon) * k
                lat = glide.lat + (p.lat - glide.lat) * k
                bearing = (glide.bearing + angleDelta(glide.bearing, target) * k + 360) % 360
              } else bearing = easeBearing(bearing, target, dt)
              const moved = lon !== cam.lon || lat !== cam.lat || Math.abs(bearing - cam.bearing) > 0.05
              // jumpTo menghentikan gestur yang sedang jalan (zoom patah-patah): tunggu zoom/putar operator selesai
              const gesture = m.isZooming() || m.isRotating()
              // kamera tertinggal: paksa frame berikut menggambar lagi walau unit sudah berhenti
              if (moved && gesture) drawnVersion = -1
              if (moved && !gesture) {
                cam = { lon, lat, bearing }
                m.jumpTo({
                  center: [lon, lat],
                  bearing,
                  padding: { top: m.getContainer().clientHeight * 0.35, bottom: 0, left: 0, right: 0 },
                })
              }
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
      if (roads) (m.getSource('roads') as GeoJSONSource | undefined)?.setData(roads)
      if (signs) (m.getSource('signs') as GeoJSONSource | undefined)?.setData(signs)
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
  }, [geofences, roads, signs, route, ready])

  return <div ref={ref} className="h-full w-full" />
}

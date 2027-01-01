'use client'

/**
 * Peta site live (MapLibre). Posisi unit diinterpolasi di klien dan source di-update maksimal 30x/detik
 * tanpa re-render React (baca store lewat getState). Docs: 06-design-system bagian 6, 04-architecture bagian 11.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import { isHauler } from '@fms/shared'
import type { Feature, FeatureCollection } from 'geojson'
import { Loader2 } from 'lucide-react'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { tr } from '@/lib/i18n'
import { anyTrackMoving, displayPos, type UnitState, useLive, useUnits } from '@/lib/live/store'
import { useSiteMap } from '@/lib/queries'
import { useTheme } from '@/lib/theme'
import { readThemeColors } from '@/lib/theme-colors'
import { areaLabelPoints } from './area-labels'
import { iconId, registerImages } from './icons'
import { pulseLevel, startUrgentPulse } from './pulse'
import {
  cameraBounds,
  cameraMinZoom,
  hiDpiBasemap,
  releaseBoundsFor,
  useSiteMapSync,
} from './site-map-layers'
import { buildStyle, LAYER_GROUPS, type LayerGroup, type MapTheme, type SiteMetaLite } from './style'

export type MapApi = {
  map: MlMap
  flyToUnit: (id: string) => void
  fitSite: () => void
}

type Props = {
  meta: SiteMetaLite
  /** ruang yang tertutup panel melayang (px), dipakai saat menampilkan seluruh site */
  padding?: { top: number; right: number; bottom: number; left: number }
  theme?: MapTheme
  geofences: FeatureCollection | null
  /** jalan + STA dari API (sebelum datang: file statis, jadi peta tidak kosong) */
  roads?: { segments: FeatureCollection; sta?: FeatureCollection; signs?: FeatureCollection } | null
  /** jenis ikon per unit (dari model alat) */
  iconOf: Record<string, string>
  layers: Record<LayerGroup, boolean>
  onReady?: (api: MapApi) => void
  /** klik kena beberapa unit yang bertumpuk: daftar id + titik klik (px di kontainer); null = tutup */
  onStack?: (stack: UnitStack | null) => void
  /** kursor di atas unit (px di kontainer + ukuran kontainer); null = keluar */
  onHover?: (hover: { id: string; x: number; y: number; w: number; h: number } | null) => void
  className?: string
}

export type UnitStack = { ids: string[]; x: number; y: number }

// 20 fps cukup halus untuk truk di skala site, dan sepertiga lebih ringan dari 30 fps
const FRAME_MS = 1000 / 20
const PULSE_FRAME_MS = 1000 / 15
/**
 * Site besar (wbn 302 unit) dilihat jauh: semua unit tetap digambar, tapi loop turun ke 10 fps.
 * Menggambar ulang 300 titik 20x per detik memakan ~80% main thread di laptop lambat (docs/07-simulator.md bagian beban).
 */
const FAR_MINZOOM = 14.5
/** Di bawah jumlah unit ini (bka 40) loop selalu 20 fps. */
const FAR_ABOVE_UNITS = 100
/** Loop render site besar saat dilihat jauh (di bawah `FAR_MINZOOM`). */
const FAR_FRAME_MS = 1000 / 10
const TRAIL_MS = 10 * 60_000
// radius klik (px) untuk menganggap unit bertumpuk
const STACK_PX = 14

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function SiteMap({
  meta,
  theme: themeProp,
  padding,
  geofences,
  roads,
  iconOf,
  layers,
  onReady,
  onStack,
  onHover,
  className,
}: Props) {
  // tablet memberi tema sendiri (shift); control room ikut tombol tema
  const appTheme = useTheme()
  const theme = themeProp ?? appTheme
  const ref = useRef<HTMLElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const iconRef = useRef(iconOf)
  iconRef.current = iconOf
  const stackRef = useRef(onStack)
  stackRef.current = onStack
  const hoverRef = useRef(onHover)
  hoverRef.current = onHover
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const site = useSiteMap()
  const siteRef = useSiteMapSync(mapRef, loaded, site.data, theme, meta, { hiDpi: true, camera: true })

  // --- buat peta (dibuat ulang hanya kalau tema berubah; meta, padding & onReady stabil per halaman)
  // biome-ignore lint/correctness/useExhaustiveDependencies: lihat komentar di atas
  useEffect(() => {
    if (!ref.current) return
    let disposed = false
    let raf = 0
    let map: MlMap | null = null
    const trail = new Map<string, { t: number; c: [number, number] }[]>()

    void import('maplibre-gl')
      .then(({ Map: MlMapCtor, NavigationControl, ScaleControl }) => {
        if (disposed || !ref.current) return
        const colors = readThemeColors()
        const site0 = siteRef.current
        map = new MlMapCtor({
          container: ref.current,
          // unit teliti ~0,15 m seperti tablet: dengan 12 (~1,2 m) truk zig-zag kiri-kanan saat di-zoom dekat
          style: buildStyle(meta, colors, theme, hiDpiBasemap(), 15, site0),
          center: meta.center,
          zoom: meta.view.zoom,
          minZoom: cameraMinZoom(meta, site0?.basemap ?? null),
          maxZoom: meta.view.max_zoom,
          bearing: meta.view.bearing,
          maxBounds: cameraBounds(meta, site0?.basemap ?? null),
          attributionControl: false,
          fadeDuration: 0,
          dragRotate: true,
          pitchWithRotate: false,
        })
        mapRef.current = map
        map.addControl(new NavigationControl({ visualizePitch: false }), 'bottom-right')
        map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right')
        map.on('error', (e) => {
          // tile/gambar tunggal gagal tidak fatal; catat untuk debug
          console.warn('peta:', e.error?.message)
        })
        map.once('style.load', () => {
          if (map) registerImages(map, colors)
        })
        map.on('load', () => {
          if (!map || disposed) return
          setLoaded(true)
          const m = map
          const api: MapApi = {
            map: m,
            flyToUnit: (id) => {
              const p = displayPos(id)
              if (!p) return
              releaseBoundsFor(m, p)
              m.flyTo({
                center: [p.lon, p.lat],
                zoom: Math.max(m.getZoom(), 15.6),
                duration: prefersReducedMotion() ? 0 : 750,
                essential: true,
              })
            },
            fitSite: () =>
              m.fitBounds(
                [
                  [meta.bounds[0], meta.bounds[1]],
                  [meta.bounds[2], meta.bounds[3]],
                ],
                { padding: padding ?? 40, duration: prefersReducedMotion() ? 0 : 600 },
              ),
          }
          // tampilan awal: seluruh site terlihat di sela panel
          m.fitBounds(
            [
              [meta.bounds[0], meta.bounds[1]],
              [meta.bounds[2], meta.bounds[3]],
            ],
            { padding: padding ?? 40, duration: 0 },
          )
          onReady?.(api)
          // akses debug & capture otomatis (Playwright)
          ;(window as unknown as { __fmsMap?: MlMap }).__fmsMap = m

          // klik & hover unit
          m.on('click', (e) => {
            const { x, y } = e.point
            const hits = m.queryRenderedFeatures(
              [
                [x - STACK_PX, y - STACK_PX],
                [x + STACK_PX, y + STACK_PX],
              ],
              { layers: ['units'] },
            )
            const ids = [...new Set(hits.map((f) => f.properties?.id as string | undefined))].filter(
              (id): id is string => !!id,
            )
            if (ids.length > 1 && stackRef.current) stackRef.current({ ids: ids.sort(), x, y })
            else {
              stackRef.current?.(null)
              if (ids[0]) useLive.getState().select(ids[0])
            }
          })
          m.on('movestart', () => {
            stackRef.current?.(null)
            hoverRef.current?.(null)
          })
          m.on('mouseenter', 'units', () => {
            m.getCanvas().style.cursor = 'pointer'
          })
          m.on('mousemove', 'units', (e) => {
            const id = e.features?.[0]?.properties?.id as string | undefined
            const box = m.getContainer()
            hoverRef.current?.(
              id ? { id, x: e.point.x, y: e.point.y, w: box.clientWidth, h: box.clientHeight } : null,
            )
          })
          m.on('mouseleave', 'units', () => {
            m.getCanvas().style.cursor = ''
            hoverRef.current?.(null)
          })
          m.on('dragstart', () => useLive.getState().setFollow(false))

          // loop render maksimal 20 fps; source cuma diganti kalau ada yang berubah di layar
          let last = 0
          let lastPulse = 0
          /** unit yang sudah di-zoom saat mulai diikuti */
          let followed: string | null = null
          let drawn = {
            version: -1,
            selected: null as string | null,
            icons: iconRef.current,
            trailAt: -1,
          }
          const reduce = prefersReducedMotion()
          /** isi fitur terakhir yang dikirim ke source per unit, supaya cuma yang berubah dikirim ulang */
          const sent = new Map<string, string>()
          let listOf: Record<string, unknown> | null = null
          let list: UnitState[] = []
          const frame = (now: number) => {
            raf = requestAnimationFrame(frame)
            const { units, version } = useUnits.getState()
            if (units !== listOf) {
              listOf = units
              list = Object.values(units)
            }
            // site besar dilihat jauh: loop 10 fps (gerak 0,1 dtk di bawah 1 piksel)
            const far = list.length > FAR_ABOVE_UNITS && m.getZoom() < FAR_MINZOOM
            if (now - last < (far ? FAR_FRAME_MS : FRAME_MS)) return
            last = now
            const { selectedUnitId, followUnit } = useLive.getState()
            if (!followUnit) followed = null
            const hasBreakdown = list.some((u) => u.st === 'breakdown')
            if (hasBreakdown && !reduce && now - lastPulse >= PULSE_FRAME_MS) {
              lastPulse = now
              const pulse = (now % 1400) / 1400
              m.setPaintProperty('unit-pulse', 'circle-radius', 14 + 12 * pulse)
              m.setPaintProperty('unit-pulse', 'circle-stroke-opacity', 1 - pulse)
            }
            // unit terpilih: halo berdenyut terang-redup supaya mudah ketemu (statis kalau reduced motion)
            if (selectedUnitId && !reduce) {
              const t = pulseLevel(now)
              m.setPaintProperty('unit-selected', 'circle-opacity', 0.08 + 0.3 * t)
              m.setPaintProperty('unit-selected', 'circle-stroke-opacity', 0.45 + 0.55 * t)
            }
            const changed =
              anyTrackMoving(now) ||
              version !== drawn.version ||
              selectedUnitId !== drawn.selected ||
              iconRef.current !== drawn.icons
            if (!changed) return
            const add: Feature[] = []
            const seen = new Set<string>()
            for (const u of list) {
              const p = displayPos(u.id, now)
              if (!p) continue
              seen.add(u.id)
              const kind = iconRef.current[u.id] ?? 'light_vehicle'
              const loadedIcon = kind.startsWith('dump_truck') ? u.ld : true
              const icon = iconId(kind, u.st, loadedIcon)
              const sel = u.id === selectedUnitId
              // unit terpilih digambar paling atas supaya tidak tertutup truk lain
              const z = sel ? 4 : u.st === 'breakdown' ? 3 : isHauler(u.cls) ? 1 : 0
              const key = `${p.lon},${p.lat},${p.hdg},${icon},${u.st},${!!u.ovs},${sel},${z}`
              if (sent.get(u.id) !== key) {
                sent.set(u.id, key)
                add.push({
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
                  properties: { id: u.id, st: u.st, hdg: p.hdg, icon, ovs: !!u.ovs, sel, z },
                })
              }
              // jejak unit terpilih
              if (u.id === selectedUnitId) {
                const list = trail.get(u.id) ?? []
                const lastPt = list[list.length - 1]
                if (!lastPt || now - lastPt.t > 1000) {
                  list.push({ t: now, c: [p.lon, p.lat] })
                  while (list.length > 0 && now - (list[0]?.t ?? now) > TRAIL_MS) list.shift()
                  trail.set(u.id, list)
                }
                if (followUnit) {
                  releaseBoundsFor(m, p)
                  // awal mengikuti: zoom masuk sekali, kalau tidak maxBounds menahan kamera di zoom seluruh site
                  m.jumpTo(
                    followed === u.id
                      ? { center: [p.lon, p.lat] }
                      : { center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 15.6) },
                  )
                  followed = u.id
                }
              }
            }
            const remove = [...sent.keys()].filter((id) => !seen.has(id))
            for (const id of remove) sent.delete(id)
            if (add.length > 0 || remove.length > 0)
              (m.getSource('units') as GeoJSONSource | undefined)?.updateData({ add, remove })
            const tl = selectedUnitId ? trail.get(selectedUnitId) : undefined
            const trailAt = tl?.[tl.length - 1]?.t ?? 0
            const trailChanged = selectedUnitId !== drawn.selected || trailAt !== drawn.trailAt
            drawn = { version, selected: selectedUnitId, icons: iconRef.current, trailAt }
            if (!trailChanged) return
            ;(m.getSource('trail') as GeoJSONSource | undefined)?.setData({
              type: 'FeatureCollection',
              features:
                tl && tl.length > 1
                  ? [
                      {
                        type: 'Feature',
                        geometry: { type: 'LineString', coordinates: tl.map((x) => x.c) },
                        properties: {},
                      },
                    ]
                  : [],
            })
          }
          raf = requestAnimationFrame(frame)
        })
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : tr('Peta gagal dimuat'))
      })

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      map?.remove()
      mapRef.current = null
      setLoaded(false)
    }
  }, [theme])

  // --- geofence dari API (+ titik nama area, dihitung sekali per perubahan geofence, bukan per frame)
  useEffect(() => {
    const m = mapRef.current
    if (!m || !loaded || !geofences) return
    ;(m.getSource('geofences') as GeoJSONSource | undefined)?.setData(geofences)
    ;(m.getSource('area-labels') as GeoJSONSource | undefined)?.setData(areaLabelPoints(geofences))
  }, [geofences, loaded])

  // --- request material aktif: garisnya berdenyut (20 fps, statis kalau reduced motion)
  useEffect(() => {
    const m = mapRef.current
    if (!m || !loaded) return
    return startUrgentPulse(m, 'gf-urgent-line', geofences)
  }, [geofences, loaded])

  // --- jalan + STA dari API (jalan baru/nonaktif dari Site Editor)
  useEffect(() => {
    const m = mapRef.current
    if (!m || !loaded || !roads) return
    ;(m.getSource('roads') as GeoJSONSource | undefined)?.setData(roads.segments)
    if (roads.sta) (m.getSource('sta') as GeoJSONSource | undefined)?.setData(roads.sta)
    if (roads.signs) (m.getSource('signs') as GeoJSONSource | undefined)?.setData(roads.signs)
  }, [roads, loaded])

  // --- visibilitas layer
  useEffect(() => {
    const m = mapRef.current
    if (!m || !loaded) return
    for (const [group, ids] of Object.entries(LAYER_GROUPS) as [LayerGroup, readonly string[]][]) {
      for (const id of ids) {
        if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', layers[group] ? 'visible' : 'none')
      }
    }
  }, [layers, loaded])

  // --- terbang ke unit saat dipilih
  useEffect(
    () =>
      useLive.subscribe((s, prev) => {
        const m = mapRef.current
        if (!m || !s.selectedUnitId || s.selectedUnitId === prev.selectedUnitId) return
        const p = displayPos(s.selectedUnitId)
        if (p)
          m.flyTo({
            center: [p.lon, p.lat],
            zoom: Math.max(m.getZoom(), 15.6),
            duration: prefersReducedMotion() ? 0 : 750,
            essential: true,
          })
      }),
    [],
  )

  return (
    <div className={className}>
      <section ref={ref} className="h-full w-full" aria-label={tr('Peta site live')} />
      {/* tutup peta sampai gaya, area kerja & jalan siap, supaya tidak tampil setengah jadi */}
      {!error && (!loaded || geofences === null || roads === null) ? (
        <div
          role="status"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bg text-ui text-ink-2"
        >
          <Loader2 className="size-6 animate-spin text-accent-text motion-reduce:animate-none" aria-hidden />
          {tr('Menyiapkan peta')}
        </div>
      ) : null}
      {error ? (
        <div className="absolute inset-0 flex items-center justify-center bg-bg/80 p-6 text-center text-ui text-ink-2">
          {tr('Peta gagal dimuat: {0}. Muat ulang halaman.', error)}
        </div>
      ) : null}
    </div>
  )
}

'use client'

/**
 * Peta dasar upload & desain pit di peta yang sudah jalan: source diganti di tempat (tanpa membangun ulang style),
 * jadi unit, geofence, dan kamera tidak berkedip saat peta dasar diaktifkan atau overlay disembunyikan.
 */
import { unionBounds } from '@fms/domain'
import type { ActiveBasemap, SiteMapData } from '@fms/shared'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { type RefObject, useEffect, useRef } from 'react'
import { readThemeColors } from '@/lib/theme-colors'
import { addStreetMap } from './street'
import { basemapLayer, basemapSource, designData, type MapTheme, type SiteMetaLite } from './style'

/** Gambar peta dasar bawaan 2x cuma di layar padat piksel yang lebar (peta live control room). */
export function hiDpiBasemap(): boolean {
  return window.devicePixelRatio > 1 && window.innerWidth > 1100
}

/** Batas geser kamera: site digabung peta dasar upload, dilebarkan 0,01 derajat. */
export function cameraBounds(
  meta: SiteMetaLite,
  basemap: ActiveBasemap | null,
): [[number, number], [number, number]] {
  return unionBounds(meta.bounds, basemap?.bounds ?? null, 0.01)
}

/** Unit yang dituju di luar batas geser (mis. ke bengkel atau kota): batasnya dilepas, kalau tidak kamera tertahan di site. */
export function releaseBoundsFor(map: MlMap, p: { lon: number; lat: number }): void {
  if (map.getMaxBounds()?.contains([p.lon, p.lat]) === false) map.setMaxBounds(null)
}

/** Zoom terjauh: peta dasar upload boleh dilihat sejauh tile terkecilnya. */
export function cameraMinZoom(meta: SiteMetaLite, basemap: ActiveBasemap | null): number {
  return Math.min(meta.view.min_zoom, basemap ? basemap.minZoom : meta.view.min_zoom)
}

/**
 * Pasang data peta site ke peta yang sudah `load`. Source `basemap` cuma diganti kalau jenis/URL tile (id + versi) berubah,
 * layer-nya dipasang lagi di posisi yang sama (sebelum layer yang tadinya di atasnya).
 */
export function applySiteMap(
  map: MlMap,
  data: SiteMapData,
  theme: MapTheme,
  meta: SiteMetaLite,
  hiDpi = false,
): void {
  const want = basemapSource(meta, theme, hiDpi, data.basemap)
  const cur = map.getSource('basemap') as { type: string; tiles?: string[] } | undefined
  const same =
    want.type === 'raster'
      ? cur?.type === 'raster' && cur.tiles?.[0] === want.tiles?.[0]
      : cur?.type === want.type
  if (!same) {
    const hadLayer = !!map.getLayer('basemap')
    const order = map.getLayersOrder()
    const beforeId = order[order.indexOf('basemap') + 1]
    if (hadLayer) map.removeLayer('basemap')
    if (cur) map.removeSource('basemap')
    map.addSource('basemap', want)
    if (hadLayer) map.addLayer(basemapLayer(theme, !!data.basemap), beforeId)
  }
  ;(map.getSource('design') as GeoJSONSource | undefined)?.setData(designData(data))
}

/**
 * Sinkron data `/api/site/map` (atau tablet) ke peta tiap data berubah, tanpa membangun ulang peta.
 * `camera`: batas geser & zoom terjauh ikut peta dasar (peta yang memang membatasi kamera).
 * Mengembalikan ref data terbaru, dipakai `buildStyle` saat peta dibuat supaya tidak memuat gambar bawaan dulu.
 */
export function useSiteMapSync(
  mapRef: RefObject<MlMap | null>,
  ready: boolean,
  data: SiteMapData | undefined,
  theme: MapTheme,
  meta: SiteMetaLite | undefined,
  opts: { hiDpi?: boolean; camera?: boolean } = {},
): RefObject<SiteMapData | null> {
  const dataRef = useRef<SiteMapData | null>(data ?? null)
  dataRef.current = data ?? null
  const { hiDpi = false, camera = false } = opts
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m || !data || !meta) return
    applySiteMap(m, data, theme, meta, hiDpi && hiDpiBasemap())
    if (camera) {
      m.setMaxBounds(cameraBounds(meta, data.basemap))
      m.setMinZoom(cameraMinZoom(meta, data.basemap))
    }
  }, [mapRef, ready, data, theme, meta, hiDpi, camera])
  useEffect(() => {
    const m = mapRef.current
    if (!ready || !m || !meta) return
    addStreetMap(m, meta, readThemeColors()).catch((e: unknown) => console.warn('peta jalan:', e))
  }, [mapRef, ready, meta])
  return dataRef
}

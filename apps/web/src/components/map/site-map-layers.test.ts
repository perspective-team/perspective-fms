import type { SiteMapData } from '@fms/shared'
import type { LayerSpecification } from 'maplibre-gl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type ThemeColors, TOKEN_NAMES } from '@/lib/theme-colors'
import { applySiteMap, cameraBounds, releaseBoundsFor } from './site-map-layers'
import { buildStyle, type SiteMetaLite } from './style'

const meta: SiteMetaLite = {
  center: [116.85, -0.62],
  bounds: [116.84, -0.63, 116.86, -0.61],
  view: { zoom: 14, min_zoom: 13, max_zoom: 19, bearing: 0 },
  basemap: {
    dark: { url: 'dark.webp', url_2x: 'dark@2x.webp' },
    light: { url: 'light.webp', url_2x: 'light@2x.webp' },
    coordinates: [
      [116.84, -0.61],
      [116.86, -0.61],
      [116.86, -0.63],
      [116.84, -0.63],
    ],
  },
}
const colors = Object.fromEntries(TOKEN_NAMES.map((n) => [n, `var(--${n})`])) as ThemeColors
const site: SiteMapData = {
  basemap: {
    id: 'BM-0007',
    version: 1733000000000,
    bounds: [116.83, -0.64, 116.87, -0.6],
    minZoom: 12,
    maxZoom: 19,
  },
  overlays: [],
}
const layer = (layers: LayerSpecification[], id: string) => layers.find((l) => l.id === id)

afterEach(() => vi.unstubAllGlobals())

describe('site map layers', () => {
  it('data peta diambil dari site di alamat, huruf peta tetap global', () => {
    vi.stubGlobal('window', { location: { pathname: '/mbma/live' } })
    const s = buildStyle(meta, colors, 'light', false, 12, site)
    const urls = JSON.stringify(s.sources).match(/"[^"]*\/api\/[^"]*"/g) ?? []
    expect(urls).toHaveLength(6)
    expect(urls.filter((u) => !u.startsWith('"/mbma/api/map/'))).toEqual([])
    expect(s.glyphs).toBe('/map/glyphs/{fontstack}/{range}.pbf')
  })

  it('buildStyle falls back to image basemap', () => {
    const s = buildStyle(meta, colors, 'light', false, 12, null)
    expect(s.sources.basemap).toMatchObject({ type: 'image', url: '/api/map/site/light.webp' })
    expect(s.sources.design).toMatchObject({ type: 'geojson' })
    expect(layer(s.layers, 'design-line')).toBeDefined()
  })

  it('buildStyle uses raster tiles for active basemap', () => {
    const s = buildStyle(meta, colors, 'light', false, 12, site)
    expect(s.sources.basemap).toEqual({
      type: 'raster',
      tiles: ['/api/map/tiles/BM-0007/{z}/{x}/{y}?v=1733000000000'],
      tileSize: 256,
      bounds: [116.83, -0.64, 116.87, -0.6],
      minzoom: 12,
      maxzoom: 19,
    })
  })

  it('cameraBounds unions site and basemap', () => {
    const [[w, s], [e, n]] = cameraBounds(meta, site.basemap)
    expect(w).toBeCloseTo(116.82)
    expect(s).toBeCloseTo(-0.65)
    expect(e).toBeCloseTo(116.88)
    expect(n).toBeCloseTo(-0.59)
    expect(cameraBounds(meta, null)[0][0]).toBeCloseTo(116.83)
  })

  it('releaseBoundsFor: batas geser dilepas cuma untuk unit di luar site', () => {
    const setMaxBounds = vi.fn()
    const map = (inside: boolean | null) =>
      ({
        getMaxBounds: () => (inside === null ? null : { contains: () => inside }),
        setMaxBounds,
      }) as never
    releaseBoundsFor(map(true), { lon: 116.85, lat: -0.62 })
    releaseBoundsFor(map(null), { lon: 106.8, lat: -6.2 })
    expect(setMaxBounds).not.toHaveBeenCalled()
    releaseBoundsFor(map(false), { lon: 106.8, lat: -6.2 })
    expect(setMaxBounds).toHaveBeenCalledWith(null)
  })

  it('applySiteMap swaps basemap source in place and keeps layer order', () => {
    const calls: string[] = []
    let src: { type: string; tiles?: string[] } = { type: 'image' }
    const design = { setData: (d: { features: unknown[] }) => calls.push(`design:${d.features.length}`) }
    const map = {
      getSource: (id: string) => (id === 'basemap' ? src : design),
      getLayer: () => ({}),
      getLayersOrder: () => ['background', 'basemap', 'contour'],
      removeLayer: (id: string) => calls.push(`removeLayer:${id}`),
      removeSource: (id: string) => calls.push(`removeSource:${id}`),
      addSource: (_id: string, s: typeof src) => {
        src = s
        calls.push(`addSource:${s.type}`)
      },
      addLayer: (l: { id: string }, before: string) => calls.push(`addLayer:${l.id}:${before}`),
    } as unknown as Parameters<typeof applySiteMap>[0]
    applySiteMap(map, site, 'dark', meta)
    expect(calls).toEqual([
      'removeLayer:basemap',
      'removeSource:basemap',
      'addSource:raster',
      'addLayer:basemap:contour',
      'design:0',
    ])
    calls.length = 0
    applySiteMap(map, site, 'dark', meta)
    expect(calls).toEqual(['design:0'])
    // id sama, versi baru (diproses ulang setelah reset): source diganti
    calls.length = 0
    const next = {
      ...site,
      basemap: { ...(site.basemap as NonNullable<SiteMapData['basemap']>), version: 1 },
    }
    applySiteMap(map, next, 'dark', meta)
    expect(calls).toContain('addSource:raster')
  })

  it('dark theme dims basemap', () => {
    const paint = (theme: 'dark' | 'light') =>
      (layer(buildStyle(meta, colors, theme, false, 12, site).layers, 'basemap') as { paint: object }).paint
    expect(paint('dark')).toMatchObject({ 'raster-brightness-max': 0.75 })
    expect(paint('light')).toMatchObject({ 'raster-brightness-max': 1 })
  })
})

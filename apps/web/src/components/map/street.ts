'use client'

/**
 * Peta jalan dari internet untuk site tes GPS (`street` di site-meta.json, petak vektor skema OpenMapTiles).
 * Dipasang sesudah peta `load`, bukan lewat `buildStyle`: server peta yang lambat atau mati tidak boleh menahan unit.
 */
import type {
  ErrorEvent,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  Map as MlMap,
  OverscaledTileID,
  VectorTileSource,
} from 'maplibre-gl'
import type { ThemeColors, TokenName } from '@/lib/theme-colors'
import type { SiteMetaLite } from './style'

const SOURCE = 'street'
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:latin'], ['get', 'name'], '']

const cls = (...v: string[]): FilterSpecification => ['in', ['get', 'class'], ['literal', v]]

/** Lebar garis (px) di zoom 8, 12, 16, 19. */
const width = (a: number, b: number, c: number, d: number): ExpressionSpecification => [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  8,
  a,
  12,
  b,
  16,
  c,
  19,
  d,
]

const ROADS = [
  {
    id: 'minor',
    color: 'line',
    filter: cls('minor', 'service', 'track', 'path'),
    minzoom: 13,
    w: [0, 0.6, 5, 20],
  },
  { id: 'mid', color: 'ink-3', filter: cls('secondary', 'tertiary'), minzoom: 10, w: [0.3, 1.4, 9, 30] },
  { id: 'main', color: 'ink-2', filter: cls('primary', 'trunk'), minzoom: 7, w: [0.8, 2.4, 12, 38] },
  { id: 'toll', color: 'ink', filter: cls('motorway'), minzoom: 5, w: [1.2, 3.2, 14, 42] },
] satisfies {
  id: string
  color: TokenName
  filter: FilterSpecification
  minzoom: number
  w: [number, number, number, number]
}[]

export function streetLayers(c: ThemeColors): LayerSpecification[] {
  const base = { source: SOURCE } as const
  const text = (size: number, color: string) => ({
    layout: { 'text-field': NAME, 'text-size': size },
    paint: { 'text-color': color, 'text-halo-color': c.bg, 'text-halo-width': 1.4 },
  })
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  return [
    {
      ...base,
      id: 'street-green',
      type: 'fill',
      'source-layer': 'landcover',
      filter: cls('wood', 'grass', 'wetland'),
      paint: { 'fill-color': c['chart-3'], 'fill-opacity': 0.08 },
    },
    {
      ...base,
      id: 'street-water',
      type: 'fill',
      'source-layer': 'water',
      paint: { 'fill-color': c['chart-1'], 'fill-opacity': 0.22 },
    },
    {
      ...base,
      id: 'street-river',
      type: 'line',
      'source-layer': 'waterway',
      minzoom: 11,
      paint: { 'line-color': c['chart-1'], 'line-opacity': 0.3, 'line-width': width(0.5, 1, 3, 8) },
    },
    {
      ...base,
      id: 'street-building',
      type: 'fill',
      'source-layer': 'building',
      minzoom: 14,
      paint: { 'fill-color': c['surface-3'], 'fill-opacity': 0.55 },
    },
    {
      ...base,
      id: 'street-rail',
      type: 'line',
      'source-layer': 'transportation',
      filter: cls('rail', 'transit'),
      minzoom: 11,
      paint: { 'line-color': c['ink-3'], 'line-width': 1, 'line-dasharray': [4, 3] },
    },
    // tepi semua kelas dulu, baru isinya: persimpangan menyatu
    ...ROADS.map(
      (r): LayerSpecification => ({
        ...base,
        id: `street-${r.id}-casing`,
        type: 'line',
        'source-layer': 'transportation',
        filter: r.filter,
        minzoom: Math.max(r.minzoom, 12),
        layout: round,
        paint: {
          'line-color': c['road-casing'],
          'line-width': width(r.w[0] + 1, r.w[1] + 1.5, r.w[2] + 2, r.w[3] + 3),
        },
      }),
    ),
    ...ROADS.map(
      (r): LayerSpecification => ({
        ...base,
        id: `street-${r.id}`,
        type: 'line',
        'source-layer': 'transportation',
        filter: r.filter,
        minzoom: r.minzoom,
        layout: round,
        paint: {
          'line-color': c[r.color],
          'line-width': width(...r.w),
        },
      }),
    ),
    {
      ...base,
      id: 'street-road-name',
      type: 'symbol',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: {
        ...text(11, c['ink-2']).layout,
        'text-font': ['Noto Sans Regular'],
        'symbol-placement': 'line',
      },
      paint: text(11, c['ink-2']).paint,
    },
    {
      ...base,
      id: 'street-place',
      type: 'symbol',
      'source-layer': 'place',
      filter: cls('city', 'town', 'suburb', 'village', 'quarter', 'neighbourhood'),
      layout: {
        'text-field': NAME,
        'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11],
        'text-font': ['Noto Sans Medium'],
        'text-max-width': 8,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      },
      paint: text(11, c.ink).paint,
    },
  ]
}

/** Jeda sebelum petak yang gagal diminta lagi. */
const RETRY_MS = 4000

/**
 * MapLibre tidak pernah meminta ulang petak yang gagal diunduh: sinyal putus sebentar saat zoom membuat peta macet di
 * gambar zoom jauh sampai halaman dimuat ulang.
 */
function retryFailedTiles(map: MlMap, url: string): void {
  const failed = new Map<string, { x: number; y: number; z: number }>()
  let noIndex = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const retry = () => {
    clearTimeout(timer)
    timer = undefined
    const tiles = [...failed.values()]
    failed.clear()
    if (noIndex) {
      noIndex = false
      ;(map.getSource(SOURCE) as VectorTileSource | undefined)?.setUrl(url)
    } else if (tiles.length > 0) map.refreshTiles(SOURCE, tiles)
  }
  map.on('error', (e: ErrorEvent & { sourceId?: string; tile?: { tileID: OverscaledTileID } }) => {
    if (e.sourceId !== SOURCE) return
    const t = e.tile?.tileID.canonical
    if (t) failed.set(`${t.z}/${t.x}/${t.y}`, { x: t.x, y: t.y, z: t.z })
    else noIndex = true
    timer ??= setTimeout(retry, RETRY_MS)
  })
  window.addEventListener('online', retry)
  map.once('remove', () => {
    clearTimeout(timer)
    window.removeEventListener('online', retry)
  })
}

/** Pasang peta jalan di bawah peta dasar: peta dasar upload tetap menang. Tanpa `street` = tidak berbuat apa-apa. */
export async function addStreetMap(map: MlMap, meta: SiteMetaLite, c: ThemeColors): Promise<void> {
  if (!meta.street || map.getSource(SOURCE)) return
  map.addSource(SOURCE, { type: 'vector', url: meta.street.url })
  for (const l of streetLayers(c)) map.addLayer(l, 'basemap')
  retryFailedTiles(map, meta.street.url)
  // syarat lisensi OpenStreetMap: sumber data terlihat di peta
  const { AttributionControl } = await import('maplibre-gl')
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
}

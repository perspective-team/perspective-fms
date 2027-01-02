'use client'

/**
 * Style MapLibre untuk peta site (docs/06-design-system.md bagian 6), urutan layer bawah ke atas.
 * Semua warna dari token tema. Data peta lokal (/map/*), tanpa tile provider.
 */
import type { ActiveBasemap, SiteMapData } from '@fms/shared'
import type { FeatureCollection } from 'geojson'
import type {
  FilterSpecification,
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl'
import { sitePath } from '@/lib/site-path'
import type { ThemeColors } from '@/lib/theme-colors'
import { iconId } from './icons'

export type SiteMetaLite = {
  center: [number, number]
  bounds: [number, number, number, number]
  view: { zoom: number; min_zoom: number; max_zoom: number; bearing: number }
  /** TileJSON peta jalan dari internet (`street.ts`), cuma site tes GPS */
  street?: { url: string }
  basemap: {
    dark: { url: string; url_2x: string }
    light: { url: string; url_2x: string }
    coordinates: [number, number][]
  }
}

export type MapTheme = 'dark' | 'light'

/** Titik STA (chainage) per jalan: titik + label, kelipatan 500 m dari zoom 15, 100 m dari zoom 16, 50 m dari zoom 17. */
export const STA_LAYERS = [
  'sta-500',
  'sta-100',
  'sta-50',
  'sta-manual',
  'sta-500-label',
  'sta-100-label',
  'sta-50-label',
  'sta-manual-label',
] as const

/** Ruas yang dinonaktifkan di Site Editor tidak digambar (file statis tanpa properti = aktif). */
const ACTIVE_ROAD = ['!=', ['get', 'is_active'], false] as unknown as FilterSpecification

export const LAYER_GROUPS = {
  contours: ['contour', 'contour-index', 'contour-label'],
  benches: ['bench-crest', 'bench-toe', 'dump-crest', 'dump-toe', 'bench-label'],
  geofences: [
    'gf-fill',
    'gf-restricted-hatch',
    'gf-line',
    'gf-urgent-line',
    'gf-line-dashed',
    'gf-loader-icon',
  ],
  roads: ['road-casing', 'road-fill', 'road-sign', 'road-sign-text', 'zone-sign', 'zone-sign-text'],
  km: ['km-post', 'km-text'],
  cameras: ['camera'],
  trail: ['trail'],
  sta: STA_LAYERS,
  signs: ['rp-sign', 'rp-sign-label'],
  design: ['design-line', 'design-point', 'design-label'],
  areaLabels: ['area-label', 'area-label-minor'],
} as const

/** Area utama diberi nama sejak tampilan seluruh site; antrian, checkpoint & zona speed baru saat zoom dekat. */
const MAJOR_AREAS = ['loading', 'dumping', 'facility', 'restricted']
export type LayerGroup = keyof typeof LAYER_GROUPS

const FONT = ['Noto Sans Regular']
const FONT_MEDIUM = ['Noto Sans Medium']

/** Lebar jalan (px) mengikuti zoom dan lebar fisik (m). */
function roadWidth(extra: number) {
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    13,
    ['+', ['*', ['coalesce', ['get', 'width_m'], 20], 0.06], extra],
    16,
    ['+', ['*', ['coalesce', ['get', 'width_m'], 20], 0.45], extra],
    19,
    ['+', ['*', ['coalesce', ['get', 'width_m'], 20], 3.6], extra],
  ] as unknown as number
}

const AUTO_STA = ['==', ['get', 'source'], 'auto']
const M500 = ['==', ['%', ['get', 'm'], 500], 0]

/** Layer STA: otomatis makin rapat saat zoom masuk (500 m dari 15, 100 m dari 16, 50 m dari 17), manual mulai 15. */
function staLayers(c: ThemeColors): LayerSpecification[] {
  // layer atas ditempatkan dulu saat label bertabrakan: manual menang, lalu 500, 100, 50 m
  const groups: { id: string; minzoom: number; filter: unknown }[] = [
    { id: 'sta-50', minzoom: 17, filter: ['all', AUTO_STA, ['!', ['get', 'm100']]] },
    { id: 'sta-100', minzoom: 16, filter: ['all', AUTO_STA, ['get', 'm100'], ['!', M500]] },
    { id: 'sta-500', minzoom: 15, filter: ['all', AUTO_STA, M500] },
    { id: 'sta-manual', minzoom: 15, filter: ['==', ['get', 'source'], 'manual'] },
  ]
  return groups.flatMap((g): LayerSpecification[] => [
    {
      id: g.id,
      type: 'circle',
      source: 'sta',
      minzoom: g.minzoom,
      filter: g.filter as FilterSpecification,
      paint: {
        'circle-radius': g.id === 'sta-manual' ? 3.5 : 2.5,
        'circle-color': c['gf-waypoint'],
        'circle-stroke-color': c.bg,
        'circle-stroke-width': 1,
      },
    },
    {
      id: `${g.id}-label`,
      type: 'symbol',
      source: 'sta',
      minzoom: g.minzoom,
      filter: g.filter as FilterSpecification,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': g.id === 'sta-manual' ? FONT_MEDIUM : FONT,
        'text-size': 10,
        // label searah jalan, digeser ke luar tepi jalan (jarak ikut lebar jalan di layar, melebar saat zoom masuk)
        'text-rotation-alignment': 'map',
        'text-rotate': ['coalesce', ['get', 'rot'], 0],
        'text-anchor': 'bottom',
        'text-offset': [
          'interpolate',
          ['exponential', 2],
          ['zoom'],
          15,
          ['literal', [0, -0.8]],
          17,
          ['literal', [0, -2.4]],
          19,
          ['literal', [0, -8]],
        ] as unknown as [number, number],
        'text-padding': 2,
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': g.id === 'sta-manual' ? c.ink : c['ink-2'],
        'text-halo-color': c.bg,
        'text-halo-width': 1.4,
      },
    },
  ])
}

/** Peta dasar upload aktif = tile raster dari server; tanpa itu gambar bawaan site per tema. */
export function basemapSource(
  meta: SiteMetaLite,
  theme: MapTheme,
  hiDpi: boolean,
  basemap: ActiveBasemap | null,
): SourceSpecification {
  if (basemap)
    return {
      type: 'raster',
      // v: tile di-cache immutable, id bisa dipakai ulang setelah reset; versi baru = URL baru = source diganti
      tiles: [sitePath(`/api/map/tiles/${basemap.id}/{z}/{x}/{y}?v=${basemap.version}`)],
      tileSize: 256,
      bounds: basemap.bounds,
      minzoom: basemap.minZoom,
      maxzoom: basemap.maxZoom,
    }
  const base = theme === 'dark' ? meta.basemap.dark : meta.basemap.light
  return {
    type: 'image',
    url: sitePath(`/api/map/site/${hiDpi ? base.url_2x : base.url}`),
    coordinates: meta.basemap.coordinates as [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ],
  }
}

/** Layer peta dasar; foto udara upload diredupkan di tema gelap supaya garis & unit tetap menonjol. */
export function basemapLayer(theme: MapTheme, raster: boolean): LayerSpecification {
  return {
    id: 'basemap',
    type: 'raster',
    source: 'basemap',
    paint: {
      'raster-opacity': 1,
      'raster-fade-duration': 0,
      'raster-resampling': 'linear',
      ...(raster ? { 'raster-brightness-max': theme === 'dark' ? 0.75 : 1 } : {}),
    },
  }
}

/** Semua overlay desain pit yang tampil digabung jadi satu source `design`. */
export function designData(site: SiteMapData | null): FeatureCollection {
  return { type: 'FeatureCollection', features: site?.overlays.flatMap((o) => o.data.features) ?? [] }
}

export function buildStyle(
  meta: SiteMetaLite,
  c: ThemeColors,
  theme: MapTheme,
  hiDpi: boolean,
  /**
   * Zoom maksimum petak data unit. Tiap posisi baru, MapLibre memotong ulang data per petak & membuat atlas ikon
   * per petak; zoom 12 = seluruh site cuma 1 sampai 2 petak (ketelitian ~1,2 m, bawaan peta lain).
   * Peta live, tablet, dan playback (unit bergerak, bisa di-zoom sampai 19) pakai 15 (~0,15 m): dengan 12 unit berjalan
   * zig-zag kiri-kanan karena posisinya terkunci ke kisi 1,2 m. Saat dilihat jauh petaknya tetap ikut zoom tampilan.
   */
  unitsMaxzoom = 12,
  /** peta dasar upload aktif + overlay desain pit (`/api/site/map`); null = gambar bawaan */
  site: SiteMapData | null = null,
): StyleSpecification {
  const layers: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': c.bg } },
    basemapLayer(theme, !!site?.basemap),
    // kontur alam
    {
      id: 'contour',
      type: 'line',
      source: 'contours',
      filter: ['!', ['get', 'index']],
      paint: { 'line-color': c.ink, 'line-opacity': 0.1, 'line-width': 0.5 },
    },
    {
      id: 'contour-index',
      type: 'line',
      source: 'contours',
      filter: ['get', 'index'],
      paint: { 'line-color': c.ink, 'line-opacity': 0.22, 'line-width': 0.8 },
    },
    {
      id: 'contour-label',
      type: 'symbol',
      source: 'contours',
      minzoom: 15,
      filter: ['get', 'index'],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['concat', 'RL ', ['to-string', ['get', 'rl']]],
        'text-font': FONT,
        'text-size': 10,
      },
      paint: {
        'text-color': c['ink-2'],
        'text-halo-color': c.bg,
        'text-halo-width': 1.2,
        'text-opacity': 0.8,
      },
    },
    // area: disposal, reklamasi, pad, stockpile, kolam, seam, bangunan
    {
      id: 'layout-fill',
      type: 'fill',
      source: 'layout',
      filter: [
        'in',
        ['get', 'layer'],
        ['literal', ['reclamation', 'pad', 'stockpile', 'pond', 'coal_seam', 'building', 'tank']],
      ],
      paint: {
        'fill-color': [
          'match',
          ['get', 'layer'],
          'pond',
          c['chart-1'],
          'coal_seam',
          c.bg,
          'building',
          c['surface-3'],
          'tank',
          c['surface-3'],
          'stockpile',
          c.bg,
          c['surface-2'],
        ],
        'fill-opacity': [
          'match',
          ['get', 'layer'],
          'pond',
          0.35,
          'coal_seam',
          0.55,
          'building',
          0.9,
          'tank',
          0.9,
          'stockpile',
          0.5,
          0.18,
        ],
      },
    },
    {
      id: 'layout-outline',
      type: 'line',
      source: 'layout',
      filter: ['in', ['get', 'layer'], ['literal', ['building', 'tank', 'pad', 'stockpile']]],
      paint: { 'line-color': c['ink-3'], 'line-width': 0.8, 'line-opacity': 0.7 },
    },
    // jenjang pit (crest padat, toe putus-putus) & disposal
    {
      id: 'bench-crest',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'bench_crest'],
      paint: {
        'line-color': c.ink,
        'line-opacity': 0.55,
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 1.4],
      },
    },
    {
      id: 'bench-toe',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'bench_toe'],
      paint: { 'line-color': c.ink, 'line-opacity': 0.35, 'line-width': 0.8, 'line-dasharray': [3, 2] },
    },
    {
      id: 'dump-crest',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'dump_crest'],
      paint: { 'line-color': c['ink-2'], 'line-opacity': 0.5, 'line-width': 1 },
    },
    {
      id: 'dump-toe',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'dump_toe'],
      paint: { 'line-color': c['ink-2'], 'line-opacity': 0.35, 'line-width': 0.8, 'line-dasharray': [3, 2] },
    },
    {
      id: 'conveyor',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'conveyor'],
      paint: { 'line-color': c['ink-2'], 'line-width': 2, 'line-dasharray': [1, 1] },
    },
    {
      id: 'boundary',
      type: 'line',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'boundary'],
      paint: { 'line-color': c['ink-2'], 'line-width': 1.2, 'line-dasharray': [8, 4], 'line-opacity': 0.7 },
    },
    // desain pit dari DXF (overlay tampil), di bawah geofence & jalan
    {
      id: 'design-line',
      type: 'line',
      source: 'design',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: {
        'line-color': c['map-design'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 18, 2],
      },
    },
    {
      id: 'design-point',
      type: 'circle',
      source: 'design',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 2, 'circle-color': c['map-design'] },
    },
    {
      // cuma titik tinggi: label di tiap vertex garis desain terlalu ramai
      id: 'design-label',
      type: 'symbol',
      source: 'design',
      minzoom: 16,
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'elev'], null]],
      layout: {
        'text-field': ['concat', ['to-string', ['get', 'elev']], ' m'],
        'text-font': FONT,
        'text-size': 10,
        'text-anchor': 'left',
        'text-offset': [0.5, 0],
      },
      paint: { 'text-color': c['map-design'], 'text-halo-color': c.bg, 'text-halo-width': 1.2 },
    },
    // geofence
    {
      id: 'gf-fill',
      type: 'fill',
      source: 'geofences',
      filter: [
        'all',
        ['in', ['get', 'type'], ['literal', ['loading', 'dumping', 'destination']]],
        ['get', 'isActive'],
      ],
      paint: {
        'fill-color': [
          'match',
          ['get', 'type'],
          'loading',
          c['gf-loading'],
          'destination',
          c['gf-destination'],
          c['gf-dumping'],
        ],
        // kotak antrian (antri) sedikit lebih pekat supaya terbaca di jalan;
        // request material (processor darurat) paling pekat supaya langsung kelihatan
        'fill-opacity': [
          'case',
          ['==', ['get', 'urgent'], true],
          0.28,
          ['match', ['get', 'type'], 'destination', 0.18, 0.12],
        ],
      },
    },
    {
      id: 'gf-restricted-hatch',
      type: 'fill',
      source: 'geofences',
      filter: ['all', ['==', ['get', 'type'], 'restricted'], ['get', 'isActive']],
      paint: { 'fill-pattern': 'hatch' },
    },
    {
      id: 'gf-line',
      type: 'line',
      source: 'geofences',
      filter: [
        'all',
        ['in', ['get', 'type'], ['literal', ['loading', 'dumping', 'destination', 'facility']]],
        ['get', 'isActive'],
        ['!=', ['get', 'urgent'], true],
      ],
      paint: {
        'line-color': [
          'match',
          ['get', 'type'],
          'loading',
          c['gf-loading'],
          'dumping',
          c['gf-dumping'],
          'destination',
          c['gf-destination'],
          'facility',
          c['gf-infra'],
          c['ink-2'],
        ],
        'line-width': ['match', ['get', 'type'], 'facility', 0.8, 1.5],
      },
    },
    // request material (processor darurat): garis putus-putus tebal, opacity-nya didenyutkan peta
    // (startPulse) selama ada yang aktif, supaya beda dari processor biasa tanpa warna baru
    {
      id: 'gf-urgent-line',
      type: 'line',
      source: 'geofences',
      filter: [
        'all',
        ['==', ['get', 'type'], 'dumping'],
        ['get', 'isActive'],
        ['==', ['get', 'urgent'], true],
      ],
      paint: {
        'line-color': c['gf-dumping'],
        'line-width': 2.5,
        'line-dasharray': [3, 1.5],
      },
    },
    {
      id: 'gf-line-dashed',
      type: 'line',
      source: 'geofences',
      filter: [
        'all',
        ['in', ['get', 'type'], ['literal', ['restricted', 'speed_zone', 'checkpoint']]],
        ['get', 'isActive'],
      ],
      paint: {
        'line-color': [
          'match',
          ['get', 'type'],
          'restricted',
          c['st-breakdown'],
          'speed_zone',
          c.accent,
          c.ink,
        ],
        'line-width': ['match', ['get', 'type'], 'restricted', 1.5, 1.2],
        'line-dasharray': [3, 2],
        'line-opacity': ['match', ['get', 'type'], 'checkpoint', 0.6, 0.9],
      },
    },
    // jalan
    {
      id: 'road-casing',
      type: 'line',
      source: 'roads',
      filter: ACTIVE_ROAD,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c['road-casing'], 'line-width': roadWidth(2.5), 'line-opacity': 0.85 },
    },
    {
      id: 'road-fill',
      type: 'line',
      source: 'roads',
      filter: ACTIVE_ROAD,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': c['road-fill'],
        'line-width': roadWidth(0),
        'line-opacity': ['match', ['get', 'kind'], 'ramp', 0.72, 'dump_ramp', 0.72, 0.88],
      },
    },
    {
      id: 'road-name',
      type: 'symbol',
      source: 'roads',
      filter: ACTIVE_ROAD,
      minzoom: 15.2,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'road'],
        'text-font': FONT_MEDIUM,
        'text-size': 10,
        'text-letter-spacing': 0.05,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
    },
    // rambu batas speed di sepanjang jalan (~600 m) & di zona speed
    {
      id: 'road-sign',
      type: 'symbol',
      source: 'roads',
      // ruas yang punya rambu batas speed dari Site Editor: rambu otomatis disembunyikan
      filter: ['all', ACTIVE_ROAD, ['!=', ['get', 'has_speed_sign'], true]] as unknown as FilterSpecification,
      minzoom: 14,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': [
          'interpolate',
          ['exponential', 2],
          ['zoom'],
          14,
          180,
          16,
          700,
          18,
          2800,
        ] as unknown as number,
        'icon-image': 'sign',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.65, 17, 0.95],
        'icon-rotation-alignment': 'viewport',
        'text-field': ['to-string', ['get', 'speed_limit_kmh']],
        'text-font': FONT_MEDIUM,
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 8.5, 17, 12],
        'text-rotation-alignment': 'viewport',
        'text-allow-overlap': false,
        'icon-allow-overlap': false,
      },
      paint: { 'text-color': c['sign-ink'] },
    },
    {
      id: 'zone-sign',
      type: 'symbol',
      source: 'geofences',
      minzoom: 14.5,
      filter: ['all', ['==', ['get', 'type'], 'speed_zone'], ['get', 'isActive']],
      layout: {
        'icon-image': 'sign',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.7, 17, 1],
        'text-field': ['to-string', ['get', 'speedLimitKmh']],
        'text-font': FONT_MEDIUM,
        'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 9, 17, 12.5],
      },
      paint: { 'text-color': c['sign-ink'] },
    },
    // STA: titik biru kecil, label kecil menyerong dari jalan; di bawah patok KM supaya patok menang tabrakan label
    ...staLayers(c),
    // rambu dari Site Editor: batas speed = lingkaran + angka, lainnya ikon per jenis; teks bebas diberi label
    {
      id: 'rp-sign',
      type: 'symbol',
      source: 'signs',
      minzoom: 14.5,
      layout: {
        'icon-image': [
          'case',
          ['==', ['get', 'sign_type'], 'speed_limit'],
          'sign',
          ['concat', 'sign-', ['get', 'sign_type']],
        ],
        // sedikit lebih besar dari rambu otomatis: rambu ini dipasang orang, harus terbaca di zoom dekat
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.75, 17, 1.1, 18.5, 1.35],
        'icon-allow-overlap': true,
        'text-field': [
          'case',
          ['==', ['get', 'sign_type'], 'speed_limit'],
          ['to-string', ['get', 'speed_limit_kmh']],
          '',
        ],
        'text-font': FONT_MEDIUM,
        'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 9.5, 17, 13.5, 18.5, 16.5],
        'text-allow-overlap': true,
      },
      paint: { 'text-color': c['sign-ink'] },
    },
    {
      id: 'rp-sign-label',
      type: 'symbol',
      source: 'signs',
      minzoom: 16,
      filter: ['==', ['get', 'sign_type'], 'text'],
      layout: {
        'text-field': ['coalesce', ['get', 'label'], ''],
        'text-font': FONT_MEDIUM,
        'text-size': 10.5,
        'text-anchor': 'top',
        'text-offset': [0, 1.4],
        'text-max-width': 10,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.4 },
    },
    // patok KM
    {
      id: 'km-post',
      type: 'symbol',
      source: 'km',
      minzoom: 13,
      layout: {
        'icon-image': ['case', ['get', 'major'], 'km-major', 'km'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.75, 17, 1],
        'text-field': ['get', 'label'],
        'text-font': FONT_MEDIUM,
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          13,
          ['case', ['get', 'major'], 9, 8],
          17,
          ['case', ['get', 'major'], 12, 10.5],
        ],
        'icon-allow-overlap': true,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': c.bg },
    },
    // kamera & label tempat
    {
      id: 'camera',
      type: 'symbol',
      source: 'cameras',
      minzoom: 14.5,
      layout: { 'icon-image': 'camera', 'icon-size': 0.9, 'icon-allow-overlap': true },
    },
    {
      id: 'bench-label',
      type: 'symbol',
      source: 'layout',
      minzoom: 15,
      filter: ['==', ['get', 'layer'], 'bench_label'],
      layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 10 },
      paint: { 'text-color': c['ink-2'], 'text-halo-color': c.bg, 'text-halo-width': 1.2 },
    },
    {
      id: 'place-label',
      type: 'symbol',
      source: 'layout',
      filter: ['==', ['get', 'layer'], 'place_label'],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': FONT_MEDIUM,
        'text-size': ['match', ['get', 'rank'], 'major', 13, 11],
        'text-letter-spacing': 0.02,
        'text-max-width': 8,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.6, 'text-opacity': 0.9 },
    },
    // nama area dari Site Editor (titik label di dalam poligon, `area-labels.ts`); di bawah unit, label bertabrakan disembunyikan
    {
      id: 'area-label',
      type: 'symbol',
      source: 'area-labels',
      minzoom: 13.8,
      filter: ['in', ['get', 'type'], ['literal', MAJOR_AREAS]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': FONT_MEDIUM,
        'text-size': ['interpolate', ['linear'], ['zoom'], 13.8, 10, 16, 12, 18, 14],
        'text-max-width': 8,
        'text-padding': 4,
        'text-letter-spacing': 0.02,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.6 },
    },
    {
      id: 'area-label-minor',
      type: 'symbol',
      source: 'area-labels',
      minzoom: 16,
      filter: ['!', ['in', ['get', 'type'], ['literal', MAJOR_AREAS]]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': FONT,
        'text-size': 10.5,
        'text-max-width': 8,
        'text-padding': 4,
      },
      paint: { 'text-color': c['ink-2'], 'text-halo-color': c.bg, 'text-halo-width': 1.4 },
    },
    // jejak unit terpilih (10 menit)
    {
      id: 'trail',
      type: 'line',
      source: 'trail',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.accent, 'line-width': 2, 'line-opacity': 0.75 },
    },
    // cincin: breakdown berdenyut, overspeed, seleksi
    {
      id: 'unit-pulse',
      type: 'circle',
      source: 'units',
      filter: ['==', ['get', 'st'], 'breakdown'],
      paint: {
        // denyut dianimasikan peta live lewat setPaintProperty, bukan lewat data unit
        'circle-radius': 18,
        'circle-color': 'transparent',
        'circle-stroke-color': c['st-breakdown'],
        'circle-stroke-width': 2,
        'circle-stroke-opacity': 0.7,
      },
    },
    {
      id: 'unit-ovs',
      type: 'circle',
      source: 'units',
      filter: ['get', 'ovs'],
      paint: {
        'circle-radius': 17,
        'circle-color': 'transparent',
        'circle-stroke-color': c['sev-serious'],
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'unit-selected',
      type: 'circle',
      source: 'units',
      filter: ['get', 'sel'],
      paint: {
        // cincin tebal + halo: unit terpilih tetap ketemu saat truk berkerumun (kuning dipakai Delay, jadi ink)
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 17, 17, 27],
        'circle-color': c.ink,
        'circle-opacity': 0.18,
        'circle-stroke-color': c.ink,
        'circle-stroke-width': 3,
      },
    },
    // Digambar sesudah road dan rambu (tidak tertutup road), sebelum unit (truk tetap di atasnya).
    // Setiap area front pasti ada excavator, jadi ikonnya digambar di tengah areanya sebagai penanda,
    // bukan dari telemetri (excavator tidak dipantau sejak 9 Des, tidak ada di data unit). Tampil di semua
    // zoom dengan ukuran sama dengan ikon unit. Area front yang masih punya unit excavator terkait (data lama)
    // dilewati supaya tidak dobel dengan ikon unit yang benar-benar dilacak.
    {
      id: 'gf-loader-icon',
      type: 'symbol',
      source: 'geofences',
      filter: [
        'all',
        ['==', ['get', 'type'], 'loading'],
        ['get', 'isActive'],
        ['!', ['to-boolean', ['get', 'loaderUnitId']]],
      ],
      layout: {
        // varian non-truk cuma didaftarkan dengan loaded = true (lihat MAKERS di icons.ts)
        'icon-image': iconId('excavator', 'operating', true),
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.52, 15, 0.64, 17, 0.78, 19, 0.9],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: { 'icon-opacity': 0.9 },
    },
    // unit
    {
      id: 'units',
      type: 'symbol',
      source: 'units',
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.52, 15, 0.64, 17, 0.78, 19, 0.9],
        'icon-rotate': ['get', 'hdg'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'z'],
      },
    },
    {
      id: 'unit-badge',
      type: 'symbol',
      source: 'units',
      filter: ['in', ['get', 'st'], ['literal', ['delay', 'standby', 'breakdown', 'maintenance']]],
      layout: {
        'icon-image': ['concat', 'badge-', ['get', 'st']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.85, 17, 1.1],
        'icon-offset': [14, -14],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-rotation-alignment': 'viewport',
      },
    },
    {
      id: 'unit-label',
      type: 'symbol',
      source: 'units',
      minzoom: 15,
      layout: {
        'text-field': ['get', 'id'],
        'text-font': FONT_MEDIUM,
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 18, 13],
        'text-offset': [0, 1.9],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.6 },
    },
  ]

  return {
    version: 8,
    name: `perspective-${theme}`,
    glyphs: '/map/glyphs/{fontstack}/{range}.pbf',
    sources: {
      basemap: basemapSource(meta, theme, hiDpi, site?.basemap ?? null),
      design: { type: 'geojson', data: designData(site) },
      contours: { type: 'geojson', data: sitePath('/api/map/site/contours.geojson') },
      // nama pit/disposal ikut profil site aktif (basemap tetap gambar bka)
      layout: { type: 'geojson', data: sitePath('/api/map/layout') },
      roads: { type: 'geojson', data: sitePath('/api/map/site/road-network.geojson') },
      km: { type: 'geojson', data: sitePath('/api/map/site/km-markers.geojson') },
      sta: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      signs: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      cameras: { type: 'geojson', data: sitePath('/api/map/site/cameras.geojson') },
      geofences: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      // diisi peta live dari geofence (`areaLabelPoints`); peta lain tetap kosong
      'area-labels': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      trail: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      // promoteId: peta live kirim cuma unit yang berubah lewat updateData
      units: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        maxzoom: unitsMaxzoom,
        promoteId: 'id',
      },
    },
    layers,
  }
}

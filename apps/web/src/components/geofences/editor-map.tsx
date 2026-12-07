'use client'

/**
 * Peta editor geofence & rute. Gambar polygon/lingkaran dan geser titik pakai event MapLibre langsung
 * (tanpa library draw). Draft & alat dibaca lewat ref supaya handler tidak perlu dipasang ulang.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import { RoadGraph, type Snap, snapEndpoint } from '@fms/domain'
import type { ActiveBasemap } from '@fms/shared'
import type { Feature, FeatureCollection, Geometry, LineString, Point } from 'geojson'
import type { GeoJSONSource, MapLayerMouseEvent, MapMouseEvent, Map as MlMap } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { registerImages } from '@/components/map/icons'
import { startPulse } from '@/components/map/pulse'
import { useSiteMapSync } from '@/components/map/site-map-layers'
import { buildStyle, LAYER_GROUPS, type SiteMetaLite, STA_LAYERS } from '@/components/map/style'
import { tr } from '@/lib/i18n'
import { type RoadsGeo, useSiteMap } from '@/lib/queries'
import { useTheme } from '@/lib/theme'
import { readThemeColors } from '@/lib/theme-colors'
import {
  type Draft,
  distanceM,
  freehandRing,
  handleCorners,
  insertAt,
  type LngLat,
  midpoints,
  openRing,
  rectRing,
  removeAt,
  ringCenter,
  scaleFactor,
  scaleRing,
  smoothLine,
  swapRing,
  translateRing,
} from './draw'

export type Tool =
  | 'select'
  | 'polygon'
  | 'circle'
  | 'rect'
  | 'pencil'
  | 'edit'
  | 'route'
  | 'road'
  | 'sta'
  | 'sign'

const KEEP = new Set([
  'background',
  'basemap',
  'bench-crest',
  'dump-crest',
  'gf-loader-icon',
  'road-casing',
  'road-fill',
  'road-name',
  'km-post',
  'place-label',
  ...STA_LAYERS,
  ...LAYER_GROUPS.signs,
  ...LAYER_GROUPS.design,
])

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

type Props = {
  meta: SiteMetaLite
  geofences: FeatureCollection | null
  selectedId: string | null
  draft: Draft | null
  tool: Tool
  onSelect: (id: string | null) => void
  onDraftChange: (d: Draft | null) => void
  /** rute: garis hasil + node terpilih (asal, waypoint, tujuan) */
  route?: LineString | null
  routeNodes?: string[]
  onNodeClick?: (nodeId: string) => void
  /** way point bisa diseret (tab Road, alat pilih): simpul tergambar dan bisa dipindah */
  nodesDraggable?: boolean
  onNodeMove?: (nodeId: string, lonlat: LngLat) => void
  /** tab Jalan: titik jalan yang sedang digambar, klik tambah titik, klik dua kali selesai */
  roadDraft?: [number, number][]
  /** garis jalan dihaluskan (Catmull-Rom) di pratinjau, sama dengan yang disimpan */
  roadSmooth?: boolean
  onRoadPoint?: (p: [number, number]) => void
  onRoadFinish?: () => void
  /** tab Rambu & STA: klik peta = titik STA manual */
  staPoint?: [number, number] | null
  onStaPoint?: (p: [number, number]) => void
  /** tab Rambu & STA: klik rambu di peta = pilih */
  onSignClick?: (id: string) => void
  /** klik garis jalan (alat pilih) = id ruas */
  onRoadClick?: (segmentId: string) => void
  /** jalan menang atas geofence saat klik (di luar tab Geofence) */
  roadFirst?: boolean
  /** ganti nilai untuk zoom ke fitur tertentu */
  focus?: { bbox: [number, number, number, number]; key: string } | null
  /** jejak hauler (garis 2 titik dengan `n`), null = mati */
  trail?: FeatureCollection | null
  /** jalan, simpul, STA dari API (sebelum datang: file statis) */
  roads?: RoadsGeo | null
  /** layer STA tampil */
  showSta?: boolean
  /** layer rambu tampil */
  showSigns?: boolean
  /** layer desain pit (overlay DXF) tampil */
  showDesign?: boolean
  /** titik pratinjau import DXF (`n`, `ok`) */
  dxfPreview?: FeatureCollection | null
  /** pratinjau DXF desain pit sebelum disimpan (garis + titik tinggi) */
  designPreview?: FeatureCollection | null
  /** kotak desain pratinjau yang jatuh di luar site (zona UTM salah), digambar kotak merah */
  designMisplaced?: [number, number, number, number] | null
  /** peta dasar upload yang sedang dilihat (belum tentu aktif), menggantikan peta aktif di editor saja */
  basemapPreview?: ActiveBasemap | null
  /** fitur terpilih yang diberi sorotan berdenyut, null = tidak ada */
  highlight?: Feature | Geometry | null
  className?: string
}

function pt(p: LngLat, props: Record<string, unknown>): Feature {
  return { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: props }
}

/** Fitur draft: isi + garis + titik sudut (+ titik tengah sisi saat edit). */
function draftFeatures(d: Draft | null, tool: Tool, cursor: LngLat | null): FeatureCollection {
  if (!d) return EMPTY
  const ring = openRing(d)
  const out: Feature[] = []
  const first = ring[0]
  // polygon lain MultiPolygon: tampil redup, klik/seret di alat ubah bentuk = jadi ring aktif
  if (d.shape === 'polygon')
    d.others?.forEach((o, k) => {
      const o0 = o[0]
      if (o0)
        out.push({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[...o, o0]] },
          properties: { role: 'other', k },
        })
    })
  if (d.closed && ring.length >= 3 && first) {
    out.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...ring, first]] },
      properties: { role: 'fill' },
    })
  } else if (ring.length > 0) {
    const line = cursor && !d.closed ? [...ring, cursor] : ring
    if (line.length >= 2)
      out.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: line },
        properties: { role: 'line' },
      })
  }
  if (d.shape === 'circle') {
    out.push(pt(d.center, { role: 'center' }))
    const edge = ring[0]
    if (edge && (tool === 'edit' || !d.closed)) out.push(pt(edge, { role: 'radius' }))
  } else {
    ring.forEach((p, i) => {
      out.push(pt(p, { role: 'vertex', i, first: i === 0 }))
    })
    if (tool === 'edit' && d.closed && ring.length >= 3) {
      for (const m of midpoints(ring)) out.push(pt(m.p, { role: 'mid', at: m.at }))
      // kotak batas + 4 pegangan sudut untuk skala dari titik tengah
      const box = handleCorners(ring)
      out.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [...box, box[0] as LngLat] },
        properties: { role: 'bbox' },
      })
      box.forEach((p, i) => {
        out.push(pt(p, { role: 'corner', i }))
      })
    }
  }
  return { type: 'FeatureCollection', features: out }
}

/** Radius tempel ujung jalan (m), sama dengan server (`snapEndpoint`). */
const SNAP_M = 25

/** Graf jalan di klien, cuma untuk pratinjau tempel (server yang memutuskan). */
function graphOf(roads: RoadsGeo | null | undefined): RoadGraph | null {
  if (!roads) return null
  type P = Record<string, unknown>
  return new RoadGraph(
    (roads.segments.features as Feature<LineString, P>[]).map((f) => ({
      id: String(f.properties.id),
      road: String(f.properties.road),
      road_name: String(f.properties.road_name),
      from_node: String(f.properties.from_node),
      to_node: String(f.properties.to_node),
      kind: String(f.properties.kind),
      length_m: Number(f.properties.length_m),
      speed_limit_kmh: Number(f.properties.speed_limit_kmh),
      grade_pct: null,
      active: f.properties.is_active !== false,
      coordinates: f.geometry.coordinates as [number, number][],
    })),
    (roads.nodes.features as Feature<Point, P>[]).map((f) => ({
      id: String(f.properties.id),
      kind: String(f.properties.kind),
      name: String(f.properties.name),
      coordinates: f.geometry.coordinates as [number, number],
    })),
  )
}

/**
 * Fitur jalan yang digambar: garis (sampai kursor), titik, cincin tempel 25 m di kursor, dan titik tempelnya
 * kalau ujung akan menempel ke simpul/ruas. Titik STA manual yang dipilih ikut di sini.
 */
function roadDraftFeatures(
  pts: LngLat[],
  cursorAt: LngLat | null,
  snap: Snap | null,
  pxPerM: number,
  sta: LngLat | null,
  smooth: boolean,
): FeatureCollection {
  const out: Feature[] = []
  const line = cursorAt ? [...pts, snap && snap.kind !== 'free' ? snap.lonlat : cursorAt] : pts
  if (line.length >= 2)
    out.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: smooth ? smoothLine(line) : line },
      properties: { role: 'line' },
    })
  pts.forEach((p, i) => {
    out.push(pt(p, { role: 'vertex', first: i === 0 }))
  })
  if (cursorAt) out.push(pt(cursorAt, { role: 'ring', r: Math.max(6, SNAP_M * pxPerM) }))
  if (snap && snap.kind !== 'free') out.push(pt(snap.lonlat, { role: 'snap' }))
  if (sta) out.push(pt(sta, { role: 'sta' }))
  return { type: 'FeatureCollection', features: out }
}

export function EditorMap(props: Props) {
  const {
    meta,
    geofences,
    selectedId,
    draft,
    tool,
    route,
    routeNodes,
    nodesDraggable = false,
    focus,
    trail,
    roads,
    showSta = true,
    showSigns = true,
    showDesign = true,
    dxfPreview,
    designPreview,
    designMisplaced,
    basemapPreview,
    highlight,
    className,
  } = props
  const ref = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const site = useSiteMap()
  const siteData = useMemo(
    () => (site.data && basemapPreview ? { ...site.data, basemap: basemapPreview } : site.data),
    [site.data, basemapPreview],
  )
  const siteRef = useSiteMapSync(map, ready, siteData, theme, meta)
  // ref ke nilai terbaru, dibaca handler peta
  const live = useRef(props)
  live.current = props
  const cursor = useRef<LngLat | null>(null)
  // goresan pensil yang sedang jalan (null = tidak sedang menggores)
  const trace = useRef<LngLat[] | null>(null)
  // way point yang sedang diseret (null = tidak sedang menyeret)
  const dragNode = useRef<string | null>(null)
  // sudut pertama persegi yang sedang ditarik (null = tidak sedang menarik)
  const rectStart = useRef<LngLat | null>(null)
  const drag = useRef<
    | { role: 'vertex' | 'center' | 'radius'; i: number }
    | { role: 'body'; from: LngLat; ring: LngLat[] }
    | { role: 'corner'; center: LngLat; start: LngLat; ring: LngLat[] }
    | null
  >(null)

  const graph = useRef<RoadGraph | null>(null)
  graph.current = useMemo(() => graphOf(roads), [roads])
  const roadCursor = useRef<LngLat | null>(null)

  const redrawRoad = () => {
    const m = map.current
    if (!m) return
    const p = live.current
    const c = p.tool === 'road' ? roadCursor.current : null
    const snap = c && graph.current ? snapEndpoint(graph.current, c, SNAP_M) : null
    // px per meter di lintang site: 2^zoom x 512 px per keliling bumi
    const pxPerM = (512 * 2 ** m.getZoom()) / (40_075_016.7 * Math.cos((meta.center[1] * Math.PI) / 180))
    // titik jalan tetap tampil setelah selesai digambar (form diisi), kursor cuma saat menggambar
    ;(m.getSource('road-draft') as GeoJSONSource | undefined)?.setData(
      roadDraftFeatures(p.roadDraft ?? [], c, snap, pxPerM, p.staPoint ?? null, p.roadSmooth ?? false),
    )
  }

  const redrawDraft = () => {
    const m = map.current
    if (!m) return
    const p = live.current
    ;(m.getSource('draft') as GeoJSONSource | undefined)?.setData(
      draftFeatures(p.draft, p.tool, cursor.current),
    )
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: peta dibuat sekali per halaman (dan saat tema berganti), handler baca ref
  useEffect(() => {
    if (!ref.current) return
    let disposed = false
    void import('maplibre-gl').then(({ Map: Ctor, NavigationControl }) => {
      if (disposed || !ref.current) return
      const c = readThemeColors()
      const style = buildStyle(meta, c, theme, false, 12, siteRef.current)
      style.layers = style.layers.filter((l) => KEEP.has(l.id))
      // jalan biru cuma di editor: penanda objek yang bisa diedit. Peta lain tetap krem.
      // Patok STA ikut biru yang sama (--gf-waypoint = --info).
      const roadFill = style.layers.find((l) => l.id === 'road-fill')
      if (roadFill?.type === 'line') roadFill.paint = { ...roadFill.paint, 'line-color': c.info }
      style.sources.geofences = { type: 'geojson', data: EMPTY, promoteId: 'id' }
      style.sources.draft = { type: 'geojson', data: EMPTY }
      style.sources.nodes = { type: 'geojson', data: '/map/road-nodes.geojson', promoteId: 'id' }
      style.sources.route = { type: 'geojson', data: EMPTY }
      style.sources.trail = { type: 'geojson', data: EMPTY }
      style.sources.sel = { type: 'geojson', data: EMPTY }
      style.sources['road-draft'] = { type: 'geojson', data: EMPTY }
      style.sources['dxf-preview'] = { type: 'geojson', data: EMPTY }
      style.sources['design-preview'] = { type: 'geojson', data: EMPTY }
      style.sources['design-misplaced'] = { type: 'geojson', data: EMPTY }
      const typeColor = [
        'match',
        ['get', 'type'],
        'loading',
        c['gf-loading'],
        'dumping',
        c['gf-dumping'],
        'destination',
        c['gf-destination'],
        'restricted',
        c['st-breakdown'],
        'speed_zone',
        c.accent,
        'checkpoint',
        c['ink-2'],
        c['ink-3'],
      ] as unknown as string
      // tebal & pekat ikut ln(n): ruas yang sering dilewati menonjol, ruas jarang tetap terlihat tipis
      const byLnN = (lo: number, mid: number, hi: number) =>
        ['interpolate', ['linear'], ['ln', ['get', 'n']], 0, lo, 4, mid, 9, hi] as unknown as number
      // di atas isi jalan tapi di bawah nama jalan, patok KM, label, dan geofence (label tidak tertutup)
      const labelAt = style.layers.findIndex((l) => l.id === 'road-name')
      style.layers.splice(
        labelAt < 0 ? style.layers.length : labelAt,
        0,
        // ruas nonaktif: garis putus abu-abu (peta lain tidak menggambarnya sama sekali)
        {
          id: 'ed-road-inactive',
          type: 'line',
          source: 'roads',
          filter: ['==', ['get', 'is_active'], false],
          layout: { 'line-cap': 'butt', 'line-join': 'round' },
          paint: { 'line-color': c['ink-3'], 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': 0.9 },
        },
        // casing gelap: jejak kuning tetap terbaca di atas isi jalan yang putih/abu-abu
        {
          id: 'trail-casing',
          type: 'line',
          source: 'trail',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': c.bg,
            'line-width': byLnN(2, 3.4, 6.5),
            'line-opacity': byLnN(0.35, 0.6, 0.85),
          },
        },
        {
          id: 'trail',
          type: 'line',
          source: 'trail',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': c.accent,
            'line-width': byLnN(0.6, 1.8, 4.5),
            'line-opacity': byLnN(0.35, 0.65, 0.95),
          },
        },
      )
      style.layers.push(
        {
          id: 'ed-gf-fill',
          type: 'fill',
          source: 'geofences',
          paint: {
            'fill-color': typeColor,
            'fill-opacity': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              0.32,
              ['get', 'isActive'],
              ['match', ['get', 'type'], 'destination', 0.18, 0.1],
              0.03,
            ],
          },
        },
        {
          id: 'ed-gf-line',
          type: 'line',
          source: 'geofences',
          paint: {
            'line-color': typeColor,
            'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, 1.2],
            'line-opacity': ['case', ['get', 'isActive'], 0.9, 0.4],
            'line-dasharray': ['case', ['get', 'isActive'], ['literal', [1, 0]], ['literal', [2, 2]]],
          },
        },
        // sorotan fitur terpilih (geofence, ruas, rute, rambu, STA): garis cyan tetap di atas tepi putih
        // (terbaca di citra satelit dan di samping zona kuning), plus pendar cyan yang berdenyut lewat startPulse
        {
          id: 'sel-glow',
          type: 'line',
          source: 'sel',
          filter: ['!=', ['geometry-type'], 'Point'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c['map-select'], 'line-width': 18, 'line-blur': 8, 'line-opacity': 0.7 },
        },
        {
          id: 'sel-casing',
          type: 'line',
          source: 'sel',
          filter: ['!=', ['geometry-type'], 'Point'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c['map-select-casing'], 'line-width': 7 },
        },
        {
          id: 'sel-line',
          type: 'line',
          source: 'sel',
          filter: ['!=', ['geometry-type'], 'Point'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c['map-select'], 'line-width': 3.5 },
        },
        {
          id: 'sel-glow-pt',
          type: 'circle',
          source: 'sel',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 20,
            'circle-color': c['map-select'],
            'circle-blur': 0.6,
            'circle-opacity': 0.5,
          },
        },
        {
          id: 'sel-pt',
          type: 'circle',
          source: 'sel',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 13,
            'circle-color': 'transparent',
            'circle-stroke-color': c['map-select'],
            'circle-stroke-width': 3,
          },
        },
        {
          id: 'sel-pt-casing',
          type: 'circle',
          source: 'sel',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 16,
            'circle-color': 'transparent',
            'circle-stroke-color': c['map-select-casing'],
            'circle-stroke-width': 1.5,
          },
        },
        {
          id: 'ed-route-casing',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.bg, 'line-width': 9, 'line-opacity': 0.7 },
        },
        {
          id: 'ed-route',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.accent, 'line-width': 5 },
        },
        // persimpangan selalu tergambar: titik cyan kecil, beda dari simpul yang bisa dipilih
        {
          id: 'ed-junction',
          type: 'circle',
          source: 'nodes',
          filter: ['==', ['get', 'kind'], 'junction'],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 2.5, 17, 5],
            'circle-color': c['gf-intersection'],
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 1,
          },
        },
        // way point: hexagon, warna dari props simpul (bawaan --gf-waypoint), membesar kalau terpilih
        {
          id: 'ed-nodes',
          type: 'symbol',
          source: 'nodes',
          layout: {
            visibility: 'none',
            'icon-image': ['concat', 'wp-', ['coalesce', ['get', 'color'], 'gf-waypoint']],
            'icon-size': ['case', ['boolean', ['feature-state', 'picked'], false], 1.3, 1],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        },
        {
          id: 'ed-nodes-label',
          type: 'symbol',
          source: 'nodes',
          layout: {
            visibility: 'none',
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'],
            'text-size': 11,
            'text-offset': [0, 1.2],
            'text-anchor': 'top',
            'text-optional': true,
          },
          paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
        },
        {
          id: 'ed-draft-fill',
          type: 'fill',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'fill'],
          paint: { 'fill-color': c.accent, 'fill-opacity': 0.18 },
        },
        {
          id: 'ed-draft-other',
          type: 'fill',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'other'],
          paint: { 'fill-color': c.accent, 'fill-opacity': 0.08 },
        },
        {
          id: 'ed-draft-line',
          type: 'line',
          source: 'draft',
          filter: ['in', ['get', 'role'], ['literal', ['fill', 'line', 'other']]],
          paint: {
            'line-color': c.accent,
            'line-width': 2,
            'line-dasharray': [
              'case',
              ['==', ['get', 'role'], 'other'],
              ['literal', [2, 2]],
              ['literal', [1, 0]],
            ],
          },
        },
        {
          id: 'ed-draft-mid',
          type: 'circle',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'mid'],
          paint: {
            'circle-radius': 4,
            'circle-color': c.accent,
            'circle-opacity': 0.5,
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 1,
          },
        },
        {
          id: 'ed-draft-handle',
          type: 'circle',
          source: 'draft',
          filter: ['in', ['get', 'role'], ['literal', ['vertex', 'center', 'radius']]],
          paint: {
            'circle-radius': ['case', ['boolean', ['get', 'first'], false], 7, 5.5],
            'circle-color': ['match', ['get', 'role'], 'center', c.ink, c.bg],
            'circle-stroke-color': c.accent,
            'circle-stroke-width': 2,
          },
        },
        {
          id: 'ed-draft-bbox',
          type: 'line',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'bbox'],
          paint: { 'line-color': c['ink-3'], 'line-width': 1, 'line-dasharray': [3, 3] },
        },
        {
          id: 'ed-draft-corner',
          type: 'circle',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'corner'],
          paint: {
            'circle-radius': 5,
            'circle-color': c.ink,
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 2,
          },
        },
        // jalan yang digambar + cincin tempel 25 m
        {
          id: 'ed-road-draft',
          type: 'line',
          source: 'road-draft',
          filter: ['==', ['get', 'role'], 'line'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.accent, 'line-width': 3 },
        },
        {
          id: 'ed-road-ring',
          type: 'circle',
          source: 'road-draft',
          filter: ['==', ['get', 'role'], 'ring'],
          paint: {
            'circle-radius': ['get', 'r'],
            'circle-color': 'transparent',
            'circle-stroke-color': c['ink-2'],
            'circle-stroke-width': 1,
            'circle-stroke-opacity': 0.7,
          },
        },
        {
          id: 'ed-road-vertex',
          type: 'circle',
          source: 'road-draft',
          filter: ['in', ['get', 'role'], ['literal', ['vertex', 'snap', 'sta']]],
          paint: {
            'circle-radius': ['match', ['get', 'role'], 'snap', 7, 'sta', 6, 4.5],
            'circle-color': ['match', ['get', 'role'], 'snap', c.accent, 'sta', c['gf-waypoint'], c.bg],
            'circle-stroke-color': ['match', ['get', 'role'], 'snap', c.bg, c.accent],
            'circle-stroke-width': 2,
          },
        },
        // desain jatuh di luar site (zona salah): kotak merah transparan supaya kelihatan posisinya
        {
          id: 'design-misplaced-fill',
          type: 'fill',
          source: 'design-misplaced',
          paint: { 'fill-color': c['st-breakdown'], 'fill-opacity': 0.12 },
        },
        {
          id: 'design-misplaced-line',
          type: 'line',
          source: 'design-misplaced',
          paint: { 'line-color': c['st-breakdown'], 'line-width': 2 },
        },
        // pratinjau desain pit: cahaya berdenyut di bawah garis supaya kelihatan mana yang baru
        {
          id: 'design-preview-glow',
          type: 'line',
          source: 'design-preview',
          filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': c.accent, 'line-width': 6, 'line-opacity': 0.3, 'line-blur': 2 },
        },
        // pratinjau desain pit: garis putus aksen (beda dari desain tersimpan yang garis penuh)
        {
          id: 'design-preview-line',
          type: 'line',
          source: 'design-preview',
          filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': c.accent, 'line-width': 1.5, 'line-dasharray': [3, 2] },
        },
        {
          id: 'design-preview-point',
          type: 'circle',
          source: 'design-preview',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 3, 'circle-color': c.accent },
        },
        // pratinjau import DXF: baris oke biru, bermasalah merah dengan cincin (bentuk beda, bukan warna saja)
        {
          id: 'dxf-ok',
          type: 'circle',
          source: 'dxf-preview',
          filter: ['==', ['get', 'ok'], true],
          paint: {
            // cincin terang membedakan dari titik waypoint (biru tepi gelap)
            'circle-radius': 7,
            'circle-color': c.info,
            'circle-stroke-color': c.ink,
            'circle-stroke-width': 2.5,
          },
        },
        {
          id: 'dxf-bad',
          type: 'circle',
          source: 'dxf-preview',
          filter: ['==', ['get', 'ok'], false],
          paint: {
            'circle-radius': 9,
            'circle-color': c.bg,
            'circle-stroke-color': c['st-breakdown'],
            'circle-stroke-width': 3,
          },
        },
        {
          id: 'dxf-label',
          type: 'symbol',
          source: 'dxf-preview',
          layout: {
            'text-field': ['to-string', ['get', 'n']],
            'text-font': ['Noto Sans Medium'],
            'text-size': 11,
            'text-offset': [0, 1.3],
            'text-anchor': 'top',
            'text-allow-overlap': true,
          },
          paint: { 'text-color': c.ink, 'text-halo-color': c.bg, 'text-halo-width': 1.5 },
        },
      )
      const m = new Ctor({
        container: ref.current,
        style,
        attributionControl: false,
        bounds: meta.bounds as [number, number, number, number],
        fitBoundsOptions: { padding: 24 },
        doubleClickZoom: false,
        maxZoom: meta.view.max_zoom,
      })
      m.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
      registerImages(m, c)
      map.current = m
      // akses debug & e2e (Playwright), pola sama dengan site-map
      ;(window as unknown as { __fmsMap?: MlMap }).__fmsMap = m

      const at = (e: MapMouseEvent): LngLat => [e.lngLat.lng, e.lngLat.lat]
      const setDraft = (d: Draft | null) => live.current.onDraftChange(d)

      m.on('click', (e: MapMouseEvent) => {
        const p = live.current
        if (p.tool === 'polygon') {
          const d = p.draft?.shape === 'polygon' && !p.draft.closed ? p.draft : null
          const ring = d?.ring ?? []
          const first = ring[0]
          // klik titik pertama = tutup polygon
          if (first && ring.length >= 3) {
            const a = m.project(first)
            if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 10) {
              setDraft({ shape: 'polygon', ring, closed: true })
              return
            }
          }
          setDraft({ shape: 'polygon', ring: [...ring, at(e)], closed: false })
          return
        }
        if (p.tool === 'circle') {
          const d = p.draft?.shape === 'circle' && !p.draft.closed ? p.draft : null
          if (!d) setDraft({ shape: 'circle', center: at(e), radiusM: 30, closed: false })
          else setDraft({ ...d, radiusM: Math.max(10, distanceM(d.center, at(e))), closed: true })
          return
        }
        if (p.tool === 'road') {
          // klik kedua dari klik dua kali jatuh di titik yang sama: abaikan
          const last = p.roadDraft?.[p.roadDraft.length - 1]
          if (last) {
            const a = m.project(last)
            if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 4) return
          }
          p.onRoadPoint?.(at(e))
          return
        }
        if (p.tool === 'sta' || p.tool === 'sign') {
          p.onStaPoint?.(at(e))
          return
        }
        if (p.tool === 'select' && p.onSignClick) {
          const r = 8
          const hit = m.queryRenderedFeatures(
            [
              [e.point.x - r, e.point.y - r],
              [e.point.x + r, e.point.y + r],
            ],
            { layers: ['rp-sign'] },
          )[0]
          if (hit?.properties?.id) {
            p.onSignClick(String(hit.properties.id))
            return
          }
        }
        if (p.tool === 'select') {
          const hit = m.queryRenderedFeatures(e.point, { layers: ['ed-gf-fill'] })
          // geofence terkecil di bawah kursor (zona kecil di dalam zona besar tetap bisa dipilih)
          const id = hit.length ? String(hit[hit.length - 1]?.properties?.id ?? '') : ''
          // klik garis jalan = buka detail ruas; di tab Geofence, geofence di bawah kursor tetap menang
          if (p.onRoadClick && (!id || p.roadFirst)) {
            const r = 6
            const road = m.queryRenderedFeatures(
              [
                [e.point.x - r, e.point.y - r],
                [e.point.x + r, e.point.y + r],
              ],
              { layers: ['road-fill', 'ed-road-inactive'] },
            )[0]
            if (road?.properties?.id) {
              p.onRoadClick(String(road.properties.id))
              return
            }
          }
          p.onSelect(id || null)
        }
      })

      m.on('dblclick', () => {
        if (live.current.tool === 'road') live.current.onRoadFinish?.()
        const d = live.current.draft
        if (live.current.tool === 'polygon' && d?.shape === 'polygon' && !d.closed && d.ring.length >= 3)
          setDraft({ ...d, closed: true })
      })

      m.on('mousemove', (e: MapMouseEvent) => {
        const p = live.current
        if (p.tool === 'road') {
          roadCursor.current = at(e)
          redrawRoad()
          return
        }
        const d = p.draft
        if (drag.current && d) {
          const g = drag.current
          if (d.shape === 'polygon' && g.role === 'body') {
            const [x, y] = at(e)
            const dx = x - g.from[0]
            const dy = y - g.from[1]
            setDraft({ ...d, ring: translateRing(g.ring, dx, dy) })
          } else if (d.shape === 'polygon' && g.role === 'corner') {
            setDraft({ ...d, ring: scaleRing(g.ring, g.center, scaleFactor(g.center, g.start, at(e))) })
          } else if (d.shape === 'polygon' && g.role === 'vertex') {
            const ring = d.ring.slice()
            ring[g.i] = at(e)
            setDraft({ ...d, ring })
          } else if (d.shape === 'circle' && g.role === 'center') {
            setDraft({ ...d, center: at(e) })
          } else if (d.shape === 'circle' && g.role === 'radius') {
            setDraft({ ...d, radiusM: Math.max(10, distanceM(d.center, at(e))) })
          }
          return
        }
        if ((p.tool === 'polygon' || p.tool === 'circle') && d && !d.closed) {
          if (d.shape === 'circle') setDraft({ ...d, radiusM: Math.max(10, distanceM(d.center, at(e))) })
          else {
            cursor.current = at(e)
            redrawDraft()
          }
        }
      })

      m.on('mousedown', 'ed-draft-handle', (e: MapLayerMouseEvent) => {
        if (live.current.tool !== 'edit') return
        const f = e.features?.[0]
        if (!f) return
        e.preventDefault()
        drag.current = { role: f.properties.role, i: Number(f.properties.i ?? 0) }
        m.dragPan.disable()
      })
      m.on('mousedown', 'ed-draft-corner', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        const f = e.features?.[0]
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || !d.closed || !f || drag.current) return
        e.preventDefault()
        const start = handleCorners(d.ring)[Number(f.properties.i ?? 0)] ?? at(e)
        drag.current = { role: 'corner', center: ringCenter(d.ring), start, ring: d.ring }
        m.dragPan.disable()
      })
      // seret badan polygon = geser utuh (titik sudut dan titik tengah tetap prioritas)
      m.on('mousedown', 'ed-draft-fill', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || !d.closed || drag.current) return
        if (
          m.queryRenderedFeatures(e.point, { layers: ['ed-draft-handle', 'ed-draft-mid', 'ed-draft-corner'] })
            .length
        )
          return
        e.preventDefault()
        drag.current = { role: 'body', from: at(e), ring: d.ring }
        m.dragPan.disable()
      })
      // polygon lain (MultiPolygon): jadi ring aktif lalu langsung bisa diseret
      m.on('mousedown', 'ed-draft-other', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        const f = e.features?.[0]
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || !f || drag.current) return
        if (m.queryRenderedFeatures(e.point, { layers: ['ed-draft-fill'] }).length) return
        const next = swapRing(d, Number(f.properties.k ?? 0))
        if (next === d || next.shape !== 'polygon') return
        e.preventDefault()
        setDraft(next)
        // mousemove pertama bisa datang sebelum render ulang: pakai draft baru, bukan yang lama
        live.current = { ...live.current, draft: next }
        drag.current = { role: 'body', from: at(e), ring: next.ring }
        m.dragPan.disable()
      })
      m.on('mouseup', () => {
        if (!drag.current) return
        drag.current = null
        m.dragPan.enable()
      })
      // persegi: tekan di satu sudut, tarik, lepas di sudut seberang. Tarikan di bawah 8 px dibatalkan.
      m.on('mousedown', (e: MapMouseEvent) => {
        if (live.current.tool !== 'rect') return
        m.dragPan.disable()
        rectStart.current = at(e)
      })
      m.on('mousemove', (e: MapMouseEvent) => {
        const a = rectStart.current
        if (live.current.tool !== 'rect' || !a) return
        setDraft({ shape: 'polygon', ring: rectRing(a, at(e)), closed: false })
      })
      m.on('mouseup', (e: MapMouseEvent) => {
        const a = rectStart.current
        if (!a) return
        rectStart.current = null
        m.dragPan.enable()
        const p0 = m.project(a)
        const far = Math.hypot(p0.x - e.point.x, p0.y - e.point.y) >= 8
        setDraft(far ? { shape: 'polygon', ring: rectRing(a, at(e)), closed: true } : null)
      })
      // pensil (infra free draw): tekan, gores, lepas. Titik baru tiap 8 px supaya state tidak dibanjiri.
      m.on('mousedown', (e: MapMouseEvent) => {
        if (live.current.tool !== 'pencil') return
        m.dragPan.disable()
        trace.current = [at(e)]
        setDraft({ shape: 'polygon', ring: [at(e)], closed: false })
      })
      m.on('mousemove', (e: MapMouseEvent) => {
        const t = trace.current
        if (live.current.tool !== 'pencil' || !t) return
        const last = t[t.length - 1]
        if (last) {
          const a = m.project(last)
          if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 8) return
        }
        t.push(at(e))
        setDraft({ shape: 'polygon', ring: [...t], closed: false })
      })
      // seret way point: tekan di hexagon, lepas di tujuan. Tidak ada pratinjau, posisi baru datang
      // dari refetch sesudah server selesai, supaya tidak ada state posisi ganda di klien.
      m.on('mousedown', 'ed-nodes', (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.id
        if (!live.current.nodesDraggable || id === undefined) return
        e.preventDefault()
        dragNode.current = String(id)
        m.dragPan.disable()
        m.getCanvas().style.cursor = 'grabbing'
      })
      m.on('mouseup', (e: MapMouseEvent) => {
        const id = dragNode.current
        if (!id) return
        dragNode.current = null
        m.dragPan.enable()
        m.getCanvas().style.cursor = ''
        live.current.onNodeMove?.(id, [e.lngLat.lng, e.lngLat.lat])
      })
      m.on('mouseup', () => {
        const t = trace.current
        if (!t) return
        trace.current = null
        m.dragPan.enable()
        const ring = freehandRing(t)
        setDraft(ring ? { shape: 'polygon', ring, closed: true } : null)
      })
      m.on('click', 'ed-draft-mid', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        const f = e.features?.[0]
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || !f) return
        setDraft({ ...d, ring: insertAt(d.ring, Number(f.properties.at), at(e)) })
      })
      m.on('contextmenu', 'ed-draft-handle', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        const f = e.features?.[0]
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || f?.properties.role !== 'vertex') return
        e.preventDefault()
        setDraft({ ...d, ring: removeAt(d.ring, Number(f.properties.i)) })
      })
      m.on('click', 'ed-nodes', (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id
        if (live.current.tool === 'route' && id) live.current.onNodeClick?.(String(id))
      })

      // kursor sesuai alat
      m.on('mouseenter', 'ed-draft-fill', () => {
        if (live.current.tool === 'edit') m.getCanvas().style.cursor = 'move'
      })
      m.on('mouseleave', 'ed-draft-fill', () => {
        m.getCanvas().style.cursor = ''
      })
      for (const layer of ['ed-draft-handle', 'ed-draft-mid', 'ed-draft-corner', 'ed-nodes']) {
        m.on('mouseenter', layer, () => {
          m.getCanvas().style.cursor = 'pointer'
        })
        m.on('mouseleave', layer, () => {
          m.getCanvas().style.cursor = ''
        })
      }

      m.on('load', () => setReady(true))
    })
    return () => {
      disposed = true
      map.current?.remove()
      map.current = null
      setReady(false)
    }
  }, [theme])

  // geofence
  useEffect(() => {
    if (ready && geofences)
      (map.current?.getSource('geofences') as GeoJSONSource | undefined)?.setData(geofences)
  }, [ready, geofences])

  // jalan yang digambar / titik STA manual
  // biome-ignore lint/correctness/useExhaustiveDependencies: redrawRoad baca ref
  useEffect(() => {
    if (tool !== 'road') roadCursor.current = null
    if (ready) redrawRoad()
  }, [ready, tool, props.roadDraft, props.roadSmooth, props.staPoint, roads])

  // jalan, simpul, STA dari DB
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !roads) return
    ;(m.getSource('roads') as GeoJSONSource | undefined)?.setData(roads.segments)
    ;(m.getSource('nodes') as GeoJSONSource | undefined)?.setData(roads.nodes)
    ;(m.getSource('sta') as GeoJSONSource | undefined)?.setData(roads.sta)
    if (roads.signs) (m.getSource('signs') as GeoJSONSource | undefined)?.setData(roads.signs)
  }, [ready, roads])

  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    for (const id of STA_LAYERS) m.setLayoutProperty(id, 'visibility', showSta ? 'visible' : 'none')
    for (const id of LAYER_GROUPS.signs) m.setLayoutProperty(id, 'visibility', showSigns ? 'visible' : 'none')
    for (const id of LAYER_GROUPS.design)
      m.setLayoutProperty(id, 'visibility', showDesign ? 'visible' : 'none')
  }, [ready, showSta, showSigns, showDesign])

  // pratinjau import DXF (null = kosong)
  useEffect(() => {
    if (ready)
      (map.current?.getSource('dxf-preview') as GeoJSONSource | undefined)?.setData(dxfPreview ?? EMPTY)
  }, [ready, dxfPreview])

  useEffect(() => {
    if (ready)
      (map.current?.getSource('design-preview') as GeoJSONSource | undefined)?.setData(designPreview ?? EMPTY)
  }, [ready, designPreview])

  // denyut garis pratinjau: 20 fps, cuma selama ada pratinjau, diam kalau pengguna minta gerak dikurangi
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !designPreview || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const start = performance.now()
    const id = window.setInterval(() => {
      if (!m.getLayer('design-preview-glow')) return // style sedang dibangun ulang (ganti tema)
      const t = (Math.sin(((performance.now() - start) / 1200) * 2 * Math.PI) + 1) / 2
      m.setPaintProperty('design-preview-glow', 'line-width', 4 + t * 8)
      m.setPaintProperty('design-preview-glow', 'line-opacity', 0.15 + t * 0.35)
    }, 50)
    return () => {
      window.clearInterval(id)
      if (m.getLayer('design-preview-glow')) {
        m.setPaintProperty('design-preview-glow', 'line-width', 6)
        m.setPaintProperty('design-preview-glow', 'line-opacity', 0.3)
      }
    }
  }, [ready, designPreview])

  useEffect(() => {
    if (!ready) return
    const b = designMisplaced
    ;(map.current?.getSource('design-misplaced') as GeoJSONSource | undefined)?.setData(
      b
        ? {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [b[0], b[1]],
                  [b[2], b[1]],
                  [b[2], b[3]],
                  [b[0], b[3]],
                  [b[0], b[1]],
                ],
              ],
            },
          }
        : EMPTY,
    )
  }, [ready, designMisplaced])

  // jejak hauler (di bawah geofence)
  useEffect(() => {
    if (ready) (map.current?.getSource('trail') as GeoJSONSource | undefined)?.setData(trail ?? EMPTY)
  }, [ready, trail])

  // sorotan berdenyut fitur terpilih; animasi cuma jalan selama ada yang dipilih
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    ;(m.getSource('sel') as GeoJSONSource | undefined)?.setData(
      !highlight
        ? EMPTY
        : highlight.type === 'Feature'
          ? highlight
          : { type: 'Feature', geometry: highlight, properties: {} },
    )
    if (!highlight) return
    return startPulse(m, [
      { layer: 'sel-glow', prop: 'line-opacity', lo: 0.15, hi: 0.75 },
      { layer: 'sel-glow-pt', prop: 'circle-opacity', lo: 0.1, hi: 0.55 },
    ])
  }, [ready, highlight])

  // sorot yang dipilih
  const prevSel = useRef<string[]>([])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    for (const id of prevSel.current) m.setFeatureState({ source: 'geofences', id }, { selected: false })
    // pilih area kerja = kotak destination-nya ikut tersorot
    const ids = selectedId
      ? [
          selectedId,
          ...(geofences?.features ?? [])
            .filter((f) => f.properties?.parentId === selectedId)
            .map((f) => String(f.properties?.id)),
        ]
      : []
    for (const id of ids) m.setFeatureState({ source: 'geofences', id }, { selected: true })
    prevSel.current = ids
  }, [ready, selectedId, geofences])

  // draft
  // biome-ignore lint/correctness/useExhaustiveDependencies: redrawDraft baca ref
  useEffect(() => {
    if (!draft || draft.closed) cursor.current = null
    if (ready) redrawDraft()
  }, [ready, draft, tool])

  // kursor & layer node sesuai alat
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    m.getCanvas().style.cursor =
      tool === 'polygon' ||
      tool === 'circle' ||
      tool === 'rect' ||
      tool === 'pencil' ||
      tool === 'road' ||
      tool === 'sta' ||
      tool === 'sign'
        ? 'crosshair'
        : ''
    const vis = tool === 'route' || nodesDraggable ? 'visible' : 'none'
    m.setLayoutProperty('ed-nodes', 'visibility', vis)
    m.setLayoutProperty('ed-nodes-label', 'visibility', vis)
    m.setLayoutProperty('ed-gf-fill', 'visibility', tool === 'route' ? 'none' : 'visible')
    m.setLayoutProperty('ed-gf-line', 'visibility', tool === 'route' ? 'none' : 'visible')
    // layer dari buildStyle, bukan punya editor: dijaga seperti di site-map kalau filter KEEP berubah
    if (m.getLayer('gf-loader-icon'))
      m.setLayoutProperty('gf-loader-icon', 'visibility', tool === 'route' ? 'none' : 'visible')
  }, [ready, tool, nodesDraggable])

  // rute
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    ;(m.getSource('route') as GeoJSONSource | undefined)?.setData(
      route ? { type: 'Feature', geometry: route, properties: {} } : EMPTY,
    )
  }, [ready, route])

  const prevNodes = useRef<string[]>([])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    for (const id of prevNodes.current) m.setFeatureState({ source: 'nodes', id }, { picked: false })
    for (const id of routeNodes ?? []) m.setFeatureState({ source: 'nodes', id }, { picked: true })
    prevNodes.current = routeNodes ?? []
  }, [ready, routeNodes])

  // zoom ke fitur
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !focus) return
    const [w, s, e, n] = focus.bbox
    // titik (rambu, STA): terbang ke titiknya, zoom cukup dekat supaya label STA 50 m terbaca
    if (w === e && s === n) m.flyTo({ center: [w, s], zoom: Math.max(m.getZoom(), 17), duration: 600 })
    else m.fitBounds(focus.bbox, { padding: 80, maxZoom: 16.5, duration: 600 })
  }, [ready, focus])

  // MapLibre memasang position: relative di kontainernya, jadi posisi diatur di pembungkus
  return (
    <div className={className}>
      <div
        ref={ref}
        className="h-full w-full"
        role="application"
        aria-label={tr('Peta editor geofence dan rute')}
      />
    </div>
  )
}

'use client'

/**
 * Peta editor geofence & rute. Gambar polygon/lingkaran dan geser titik pakai event MapLibre langsung
 * (tanpa library draw). Draft & alat dibaca lewat ref supaya handler tidak perlu dipasang ulang.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import { NODE_WARP_M, RoadGraph, type Snap, snapEndpoint, warpLineEnd } from '@fms/domain'
import type { ActiveBasemap } from '@fms/shared'
import { centerOfMass, pointToPolygonDistance } from '@turf/turf'
import type { Feature, FeatureCollection, Geometry, LineString, MultiPolygon, Point, Polygon } from 'geojson'
import type {
  ExpressionSpecification,
  GeoJSONSource,
  MapLayerMouseEvent,
  MapMouseEvent,
  Map as MlMap,
} from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { registerImages } from '@/components/map/icons'
import { startPulse, startUrgentPulse } from '@/components/map/pulse'
import { useSiteMapSync } from '@/components/map/site-map-layers'
import { buildStyle, LAYER_GROUPS, type SiteMetaLite, STA_LAYERS } from '@/components/map/style'
import { tr } from '@/lib/i18n'
import { type RoadsGeo, useSiteMap } from '@/lib/queries'
import { sitePath } from '@/lib/site-path'
import { useTheme } from '@/lib/theme'
import { readThemeColors } from '@/lib/theme-colors'
import {
  angleOf,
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
  rotateHandle,
  rotateRing,
  STOP_NODE_MAX_M,
  scaleFactor,
  scaleRing,
  smoothLine,
  snapAngle,
  swapRing,
  toPolygon,
  translateRing,
} from './draw'
import { setTrailHover, TrailHoverCard } from './map-layers'
import { indexTrail, pathLengthM, type TrailIndex, trafficLevel, trailPath } from './trail-path'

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
  | 'waypoint'
  /** disposal satu paket: sekali klik = lingkaran processor siap pakai (kotak antrian dibuat server) */
  | 'dispo'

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
  /** satu langkah ubah bentuk dimulai dari draft ini (untuk undo): sekali per seret, sekali per klik */
  onDraftStep?: (before: Draft | null) => void
  /** rute: garis hasil + node terpilih (asal, waypoint, tujuan) */
  route?: LineString | null
  routeNodes?: string[]
  onNodeClick?: (nodeId: string) => void
  /** way point bisa diseret (tab Road, alat pilih): simpul tergambar dan bisa dipindah */
  nodesDraggable?: boolean
  /** false = batal atau gagal (pratinjau seret langsung dibuang); sukses = pratinjau dibuang saat jalan baru datang */
  onNodeMove?: (nodeId: string, lonlat: LngLat) => Promise<boolean>
  /**
   * Alat Pilih: geofence terpilih ditekan lalu ditarik = mulai ubah bentuk (sama dengan tombol Ubah bentuk)
   * dan langsung geser. Kembalikan draft-nya, null kalau tidak boleh diubah.
   */
  onBeginEdit?: () => Draft | null
  /** pratinjau ujung road ikut area kerja yang digeser (sakelar di form, bawaan true) */
  followRoadEnd?: boolean
  /** tab Road: ruas terpilih yang engselnya (titik belok di tengah garis) bisa diseret, null = tidak */
  reshapeRoad?: { id: string; coords: LngLat[] } | null
  /** engsel dilepas atau dihapus (klik kanan): garis baru. false = batal/gagal, pratinjau dibuang */
  onRoadReshape?: (id: string, coords: LngLat[]) => Promise<boolean>
  /** klik way point tanpa menyeret (tab Road, alat pilih) = pilih untuk ganti warna */
  onNodePick?: (nodeId: string) => void
  /** alat way point: klik di road = titik way point baru */
  onWaypointPoint?: (p: LngLat) => void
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
      // pegangan putar di atas kotak, dengan tangkai dari sisi atas
      const [base, knob] = rotateHandle(ring)
      out.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [base, knob] },
        properties: { role: 'rotate-stem' },
      })
      out.push(pt(knob, { role: 'rotate' }))
    }
  }
  return { type: 'FeatureCollection', features: out }
}

/**
 * Simpul yang digambar sebagai persimpangan: tersambung 3 ruas atau lebih (dari API). Data statis sebelum API
 * datang tidak punya `degree`, jadi jatuh ke `kind` junction. Ujung road buntu tetap hexagon.
 */
const IS_INTERSECTION: ExpressionSpecification = [
  'case',
  ['has', 'degree'],
  ['>=', ['get', 'degree'], 3],
  ['==', ['get', 'kind'], 'junction'],
]

/** Jari-jari awal disposal satu paket (m); bisa diubah sesudahnya seperti lingkaran biasa. */
export const DISPO_RADIUS_M = 60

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
    reshapeRoad = null,
    followRoadEnd = true,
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
  const trailIx = useRef<TrailIndex>(indexTrail(null))
  live.current = props
  const cursor = useRef<LngLat | null>(null)
  // goresan pensil yang sedang jalan (null = tidak sedang menggores)
  const trace = useRef<LngLat[] | null>(null)
  // way point yang sedang diseret (null = tidak sedang menyeret)
  const dragNode = useRef<string | null>(null)
  /** posisi layar saat mulai menekan way point: lepas di dekatnya = klik, bukan seret */
  const dragFrom = useRef<{ x: number; y: number } | null>(null)
  /** engsel road yang sedang diseret: indeks + garis kerja (salinan) */
  const vtx = useRef<{ id: string; i: number; coords: LngLat[]; x: number; y: number; raf: number } | null>(
    null,
  )
  /** garis road yang sudah dikirim tapi data barunya belum datang: tetap digambar supaya tidak meloncat balik */
  const vtxPending = useRef(false)
  /** langkah undo seret ini sudah dicatat (direset saat seret selesai) */
  const stepSaved = useRef(false)
  /** tekan di geofence terpilih (alat Pilih): baru jadi geser kalau kursor pindah > 3 px, selain itu klik biasa */
  const grab = useRef<{ x: number; y: number; from: LngLat } | null>(null)
  /** klik way point sudah ditangani di mouseup: klik peta berikutnya diabaikan (tidak memilih ruas di bawahnya) */
  const nodePicked = useRef(false)
  /** pratinjau seret way point: ruas yang menempel + posisi asal, dibuang saat data jalan baru datang */
  const nodeDrag = useRef<{
    id: string
    color: string | null
    origin: LngLat
    segs: { coords: LngLat[]; from: boolean; to: boolean }[]
    /** true = titik henti area kerja yang ikut area-nya digeser (bukan way point yang diseret) */
    area?: boolean
    raf: number
    clearAt: ReturnType<typeof setTimeout> | null
  } | null>(null)

  /** Gambar pratinjau seret: hexagon di `at`, ujung ruas yang menempel ikut ke `at`, lingkaran di posisi asal. */
  function drawDrag(at: LngLat, dropped: boolean) {
    const m = map.current
    const d = nodeDrag.current
    if (!m || !d) return
    if (!dropped) m.setFeatureState({ source: 'nodes', id: d.id }, { dragging: true })
    // ditekuk sama persis dengan server (moveNodeTx), jadi pratinjau = hasil simpan
    const features: Feature[] = d.segs.map((sg) => {
      const coords = warpLineEnd(
        sg.coords,
        at,
        sg.from && sg.to ? 'both' : sg.from ? 'start' : 'end',
        undefined,
        NODE_WARP_M,
      )
      return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }
    })
    features.push(pt(d.origin, { role: 'origin' }), pt(at, { role: 'node', color: d.color, dropped }))
    ;(m.getSource('node-drag') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
  }

  /** Engsel ruas terpilih: titik tengah garis sebagai pegangan, plus garis pratinjau kalau sedang diubah. */
  function drawReshape(coords: LngLat[] | null, line: boolean, active = -1) {
    const m = map.current
    const src = m?.getSource('road-edit') as GeoJSONSource | undefined
    if (!src) return
    if (!coords) return src.setData(EMPTY)
    const features: Feature[] = coords
      .slice(1, -1)
      .map((p, k) => pt(p, { role: 'vertex', i: k + 1, active: k + 1 === active }))
    if (line)
      features.unshift({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: { role: 'line' },
      })
    src.setData({ type: 'FeatureCollection', features })
  }

  /** Buang pratinjau seret dan bayangan di posisi asal. */
  function clearDrag() {
    const d = nodeDrag.current
    if (!d) return
    cancelAnimationFrame(d.raf)
    if (d.clearAt) clearTimeout(d.clearAt)
    nodeDrag.current = null
    const m = map.current
    if (!m) return
    if (m.getSource('nodes')) m.setFeatureState({ source: 'nodes', id: d.id }, { dragging: false })
    ;(m.getSource('node-drag') as GeoJSONSource | undefined)?.setData(EMPTY)
  }
  // sudut pertama persegi yang sedang ditarik (null = tidak sedang menarik)
  const rectStart = useRef<LngLat | null>(null)
  const drag = useRef<
    | { role: 'vertex' | 'center' | 'radius'; i: number }
    | { role: 'body'; from: LngLat; ring: LngLat[] }
    | { role: 'body-circle'; from: LngLat; center: LngLat }
    | { role: 'corner'; center: LngLat; start: LngLat; ring: LngLat[] }
    | { role: 'rotate'; center: LngLat; a0: number; ring: LngLat[]; others?: LngLat[][] }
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
      style.sources.nodes = {
        type: 'geojson',
        data: sitePath('/api/map/site/road-nodes.geojson'),
        promoteId: 'id',
      }
      style.sources.route = { type: 'geojson', data: EMPTY }
      // generateId: id fitur = urutan di data, dipakai menelusuri jalur saat hover
      style.sources.trail = { type: 'geojson', data: EMPTY, generateId: true }
      style.sources['trail-path'] = { type: 'geojson', data: EMPTY }
      style.sources.sel = { type: 'geojson', data: EMPTY }
      style.sources['node-drag'] = { type: 'geojson', data: EMPTY }
      style.sources['road-edit'] = { type: 'geojson', data: EMPTY }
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
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              15,
              byLnN(2, 3.4, 6.5),
              19,
              byLnN(3.6, 5.8, 10.5),
            ] as unknown as number,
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
            // zoom dekat: garis ikut melebar supaya ruas jarang tetap terlihat dan bisa disorot
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              15,
              byLnN(0.6, 1.8, 4.5),
              19,
              byLnN(1.6, 3.6, 8),
            ] as unknown as number,
            'line-opacity': byLnN(0.45, 0.7, 0.95),
          },
        },
        // jalur yang di-hover (jejak lain disembunyikan): casing gelap + garis terang di atasnya
        {
          id: 'trail-path-casing',
          type: 'line',
          source: 'trail-path',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': c.bg,
            'line-width': ['interpolate', ['linear'], ['zoom'], 15, 5, 19, 10] as unknown as number,
            'line-opacity': 0.85,
          },
        },
        {
          id: 'trail-path-line',
          type: 'line',
          source: 'trail-path',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': c.accent,
            'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2.5, 19, 6] as unknown as number,
          },
        },
        // area sorot tak terlihat: garis jejak tipis tetap mudah kena kursor untuk tooltip
        {
          id: 'trail-hit',
          type: 'line',
          source: 'trail',
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': c.accent, 'line-width': 12, 'line-opacity': 0 },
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
          // request material aktif digambar layer ed-gf-urgent (putus-putus, berdenyut)
          filter: ['!', ['all', ['==', ['get', 'urgent'], true], ['get', 'isActive']]],
          paint: {
            'line-color': typeColor,
            'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, 1.2],
            'line-opacity': ['case', ['get', 'isActive'], 0.9, 0.4],
            'line-dasharray': ['case', ['get', 'isActive'], ['literal', [1, 0]], ['literal', [2, 2]]],
          },
        },
        {
          id: 'ed-gf-urgent',
          type: 'line',
          source: 'geofences',
          filter: ['all', ['==', ['get', 'urgent'], true], ['get', 'isActive']],
          paint: {
            'line-color': typeColor,
            'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3.5, 2.5],
            'line-dasharray': [3, 1.5],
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
          filter: IS_INTERSECTION,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 7],
            'circle-color': c['gf-intersection'],
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 1.5,
            // yang sedang diseret tinggal bayangan di tempat asalnya
            'circle-opacity': ['case', ['boolean', ['feature-state', 'dragging'], false], 0.3, 1],
          },
        },
        // way point: hexagon, warna dari props simpul (bawaan --gf-waypoint). Yang terpilih digambar
        // layer ed-nodes-picked (1,3x): icon-size layout tidak boleh pakai feature-state, jadi lewat filter id
        {
          id: 'ed-nodes',
          type: 'symbol',
          source: 'nodes',
          layout: {
            visibility: 'none',
            'icon-image': ['concat', 'wp-', ['coalesce', ['get', 'color'], 'gf-waypoint']],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          // yang sedang diseret tinggal bayangan di tempat asalnya
          paint: { 'icon-opacity': ['case', ['boolean', ['feature-state', 'dragging'], false], 0.3, 1] },
        },
        {
          id: 'ed-nodes-picked',
          type: 'symbol',
          source: 'nodes',
          filter: ['in', ['get', 'id'], ['literal', []]],
          layout: {
            visibility: 'none',
            'icon-image': ['concat', 'wp-', ['coalesce', ['get', 'color'], 'gf-waypoint']],
            'icon-size': 1.3,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: { 'icon-opacity': ['case', ['boolean', ['feature-state', 'dragging'], false], 0.3, 1] },
        },
        // seret way point: ruas yang menempel ikut melar dan hexagon ikut kursor (pratinjau di klien,
        // posisi sebenarnya tetap dari server sesudah disimpan)
        {
          id: 'ed-drag-road-casing',
          type: 'line',
          source: 'node-drag',
          filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.bg, 'line-width': 9, 'line-opacity': 0.85 },
        },
        {
          id: 'ed-drag-road',
          type: 'line',
          source: 'node-drag',
          filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.info, 'line-width': 5 },
        },
        {
          id: 'ed-drag-origin',
          type: 'circle',
          source: 'node-drag',
          filter: ['==', ['get', 'role'], 'origin'],
          paint: {
            'circle-radius': 6,
            'circle-color': c.bg,
            'circle-opacity': 0.4,
            'circle-stroke-color': c.info,
            'circle-stroke-width': 2,
          },
        },
        // engsel ruas terpilih (tab Road): titik belok di tengah garis, ujungnya simpul (hexagon) jadi tidak ikut
        {
          id: 'ed-road-edit-casing',
          type: 'line',
          source: 'road-edit',
          filter: ['==', ['get', 'role'], 'line'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.bg, 'line-width': 9, 'line-opacity': 0.85 },
        },
        {
          id: 'ed-road-edit-line',
          type: 'line',
          source: 'road-edit',
          filter: ['==', ['get', 'role'], 'line'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.info, 'line-width': 5 },
        },
        {
          id: 'ed-road-bend',
          type: 'circle',
          source: 'road-edit',
          filter: ['==', ['get', 'role'], 'vertex'],
          paint: {
            'circle-radius': ['case', ['get', 'active'], 7, 4.5],
            'circle-color': c.bg,
            'circle-stroke-color': c.info,
            'circle-stroke-width': 2,
          },
        },
        {
          id: 'ed-drag-node',
          type: 'symbol',
          source: 'node-drag',
          filter: ['==', ['get', 'role'], 'node'],
          layout: {
            'icon-image': ['concat', 'wp-', ['coalesce', ['get', 'color'], 'gf-waypoint']],
            'icon-size': ['case', ['get', 'dropped'], 1.3, 1.45],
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
        {
          id: 'ed-draft-rotate-stem',
          type: 'line',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'rotate-stem'],
          paint: { 'line-color': c['ink-3'], 'line-width': 1 },
        },
        {
          id: 'ed-draft-rotate',
          type: 'circle',
          source: 'draft',
          filter: ['==', ['get', 'role'], 'rotate'],
          paint: {
            'circle-radius': 7,
            'circle-color': c.accent,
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
      // Undo: tiap seret dicatat sekali (di gerakan pertama), tiap klik/hapus titik sekali. Cuma saat
      // mengubah bentuk (alat edit) atau menaruh titik polygon; pratinjau alat lain tidak dicatat.
      const setDraft = (d: Draft | null) => {
        const p = live.current
        if ((p.tool === 'edit' || p.tool === 'polygon') && !stepSaved.current) {
          p.onDraftStep?.(p.draft)
          if (drag.current) stepSaved.current = true
        }
        p.onDraftChange(d)
      }

      m.on('click', (e: MapMouseEvent) => {
        const p = live.current
        if (nodePicked.current) {
          nodePicked.current = false
          return
        }
        if (p.tool === 'waypoint') {
          p.onWaypointPoint?.(at(e))
          return
        }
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
        if (p.tool === 'dispo') {
          setDraft({ shape: 'circle', center: at(e), radiusM: DISPO_RADIUS_M, closed: true })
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
        // tekan di geofence terpilih lalu tarik: masuk mode ubah bentuk dan langsung geser
        const gb = grab.current
        if (gb && Math.hypot(e.point.x - gb.x, e.point.y - gb.y) > 3) {
          grab.current = null
          const next = p.onBeginEdit?.() ?? null
          if (!next) {
            m.dragPan.enable()
            return
          }
          // mousemove berikutnya bisa datang sebelum render ulang: pakai draft dan alat baru
          live.current = { ...live.current, draft: next, tool: 'edit' }
          drag.current =
            next.shape === 'circle'
              ? { role: 'body-circle', from: gb.from, center: next.center }
              : { role: 'body', from: gb.from, ring: next.ring }
          m.getCanvas().style.cursor = 'grabbing'
        }
        const d = live.current.draft
        if (drag.current && d) {
          const g = drag.current
          if (d.shape === 'circle' && g.role === 'body-circle') {
            const [x, y] = at(e)
            setDraft({ ...d, center: [g.center[0] + x - g.from[0], g.center[1] + y - g.from[1]] })
          } else if (d.shape === 'polygon' && g.role === 'rotate') {
            // tahan Shift = per 15 derajat
            const raw = angleOf(g.center, at(e)) - g.a0
            const rad = e.originalEvent.shiftKey ? snapAngle(raw) : raw
            setDraft({
              ...d,
              ring: rotateRing(g.ring, g.center, rad),
              ...(g.others ? { others: g.others.map((r) => rotateRing(r, g.center, rad)) } : {}),
            })
          } else if (d.shape === 'polygon' && g.role === 'body') {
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
      // seret pegangan putar: putar seluruh bentuk (termasuk polygon lain MultiPolygon) di sekitar tengah kotak
      m.on('mousedown', 'ed-draft-rotate', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        if (live.current.tool !== 'edit' || d?.shape !== 'polygon' || !d.closed || drag.current) return
        e.preventDefault()
        const center = ringCenter(d.ring)
        drag.current = {
          role: 'rotate',
          center,
          a0: angleOf(center, at(e)),
          ring: d.ring,
          ...(d.others ? { others: d.others } : {}),
        }
        m.dragPan.disable()
        m.getCanvas().style.cursor = 'grabbing'
      })
      // alat Pilih: tekan di geofence yang sedang terpilih = siap geser (mulai kalau kursor pindah)
      m.on('mousedown', 'ed-gf-fill', (e: MapLayerMouseEvent) => {
        const p = live.current
        if (p.tool !== 'select' || !p.onBeginEdit || !p.selectedId || drag.current) return
        const hit = e.features?.some((f) => f.properties?.id === p.selectedId)
        if (!hit) return
        e.preventDefault()
        grab.current = { x: e.point.x, y: e.point.y, from: at(e) }
        m.dragPan.disable()
      })
      // seret badan polygon = geser utuh (titik sudut dan titik tengah tetap prioritas)
      m.on('mousedown', 'ed-draft-fill', (e: MapLayerMouseEvent) => {
        const d = live.current.draft
        if (live.current.tool !== 'edit' || !d?.closed || drag.current) return
        if (
          m.queryRenderedFeatures(e.point, {
            layers: ['ed-draft-handle', 'ed-draft-mid', 'ed-draft-corner', 'ed-draft-rotate'],
          }).length
        )
          return
        e.preventDefault()
        drag.current =
          d.shape === 'circle'
            ? { role: 'body-circle', from: at(e), center: d.center }
            : { role: 'body', from: at(e), ring: d.ring }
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
        // tekan tanpa tarik di geofence terpilih: klik biasa, peta boleh digeser lagi
        if (grab.current) {
          grab.current = null
          m.dragPan.enable()
        }
        if (!drag.current) return
        drag.current = null
        stepSaved.current = false
        m.dragPan.enable()
        m.getCanvas().style.cursor = ''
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
      // way point terpilih ada di layer ed-nodes-picked: dua layer dapat pegangan yang sama
      const onNodeDown = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0]
        const id = f?.id
        if (!live.current.nodesDraggable || id === undefined || !f) return
        e.preventDefault()
        clearDrag()
        dragNode.current = String(id)
        dragFrom.current = { x: e.point.x, y: e.point.y }
        const nodeId = String(id)
        const segs = ((live.current.roads?.segments.features ?? []) as Feature<LineString>[])
          .filter((s) => s.properties?.from_node === nodeId || s.properties?.to_node === nodeId)
          .map((s) => ({
            coords: s.geometry.coordinates as LngLat[],
            from: s.properties?.from_node === nodeId,
            to: s.properties?.to_node === nodeId,
          }))
        nodeDrag.current = {
          id: nodeId,
          color: typeof f.properties?.color === 'string' ? f.properties.color : null,
          origin: (f.geometry as Point).coordinates as LngLat,
          segs,
          raf: 0,
          clearAt: null,
        }
        m.dragPan.disable()
        m.getCanvas().style.cursor = 'grabbing'
      }
      // pratinjau maksimal sekali per frame, cuma selama ada yang diseret
      m.on('mousemove', (e: MapMouseEvent) => {
        const d = nodeDrag.current
        if (!d || !dragNode.current) return
        const at: LngLat = [e.lngLat.lng, e.lngLat.lat]
        cancelAnimationFrame(d.raf)
        d.raf = requestAnimationFrame(() => drawDrag(at, false))
      })
      const onNodeClick = (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id
        if (live.current.tool === 'route' && id) live.current.onNodeClick?.(String(id))
      }
      // persimpangan (ed-junction) juga bisa diseret dan dipilih, sama dengan way point
      for (const layer of ['ed-nodes', 'ed-nodes-picked', 'ed-junction']) {
        m.on('mousedown', layer, onNodeDown)
        m.on('click', layer, onNodeClick)
      }
      // engsel road: tekan, seret, lepas = simpan garis baru; klik kanan = hapus engsel itu
      m.on('mousedown', 'ed-road-bend', (e: MapLayerMouseEvent) => {
        const r = live.current.reshapeRoad
        const i = Number(e.features?.[0]?.properties?.i)
        if (!r || !live.current.onRoadReshape || !Number.isInteger(i) || e.originalEvent.button !== 0) return
        e.preventDefault()
        vtx.current = {
          id: r.id,
          i,
          coords: r.coords.map((p) => [...p] as LngLat),
          x: e.point.x,
          y: e.point.y,
          raf: 0,
        }
        m.dragPan.disable()
        m.getCanvas().style.cursor = 'grabbing'
      })
      m.on('mousemove', (e: MapMouseEvent) => {
        const v = vtx.current
        if (!v) return
        v.coords[v.i] = at(e)
        cancelAnimationFrame(v.raf)
        v.raf = requestAnimationFrame(() => drawReshape(v.coords, true, v.i))
      })
      m.on('mouseup', (e: MapMouseEvent) => {
        const v = vtx.current
        if (!v) return
        vtx.current = null
        cancelAnimationFrame(v.raf)
        m.dragPan.enable()
        m.getCanvas().style.cursor = ''
        if (Math.hypot(e.point.x - v.x, e.point.y - v.y) < 3)
          return drawReshape(live.current.reshapeRoad?.coords ?? null, false)
        vtxPending.current = true
        drawReshape(v.coords, true)
        void live.current.onRoadReshape?.(v.id, v.coords).then((ok) => {
          if (ok) return
          vtxPending.current = false
          drawReshape(live.current.reshapeRoad?.coords ?? null, false)
        })
      })
      m.on('contextmenu', 'ed-road-bend', (e: MapLayerMouseEvent) => {
        const r = live.current.reshapeRoad
        const i = Number(e.features?.[0]?.properties?.i)
        if (!r || !live.current.onRoadReshape || !Number.isInteger(i) || r.coords.length <= 2) return
        e.preventDefault()
        const next = r.coords.filter((_, k) => k !== i)
        vtxPending.current = true
        drawReshape(next, true)
        void live.current.onRoadReshape(r.id, next).then((ok) => {
          if (ok) return
          vtxPending.current = false
          drawReshape(live.current.reshapeRoad?.coords ?? null, false)
        })
      })
      m.on('mouseup', (e: MapMouseEvent) => {
        const id = dragNode.current
        if (!id) return
        dragNode.current = null
        m.dragPan.enable()
        m.getCanvas().style.cursor = ''
        const from = dragFrom.current
        dragFrom.current = null
        // lepas di tempat (di bawah 4 px) = klik: pilih way point, jangan kirim geser sejauh nol
        if (from && Math.hypot(from.x - e.point.x, from.y - e.point.y) < 4) {
          clearDrag()
          nodePicked.current = true
          live.current.onNodePick?.(id)
          return
        }
        // pratinjau diam di titik lepas sampai data jalan baru datang (atau batal / gagal: dibuang 15 detik)
        const d = nodeDrag.current
        if (d) {
          cancelAnimationFrame(d.raf)
          drawDrag([e.lngLat.lng, e.lngLat.lat], true)
          d.clearAt = setTimeout(clearDrag, 15_000)
        }
        void Promise.resolve(live.current.onNodeMove?.(id, [e.lngLat.lng, e.lngLat.lat])).then((ok) => {
          if (ok === false) clearDrag()
        })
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

      // kursor sesuai alat
      m.on('mouseenter', 'ed-draft-fill', () => {
        if (live.current.tool === 'edit') m.getCanvas().style.cursor = 'move'
      })
      m.on('mouseleave', 'ed-draft-fill', () => {
        m.getCanvas().style.cursor = ''
      })
      for (const layer of [
        'ed-road-bend',
        'ed-draft-handle',
        'ed-draft-mid',
        'ed-draft-corner',
        'ed-draft-rotate',
        'ed-nodes',
        'ed-nodes-picked',
        'ed-junction',
      ]) {
        m.on('mouseenter', layer, () => {
          m.getCanvas().style.cursor = 'pointer'
        })
        m.on('mouseleave', layer, () => {
          m.getCanvas().style.cursor = ''
        })
      }

      // tooltip jejak: unit yang lewat ruas di bawah kursor, cuma saat alat pilih (tidak mengganggu menggambar)
      // jalur yang di-hover saja yang tampil (jejak lain disembunyikan); dihitung ulang cuma kalau ruas di bawah kursor berganti
      let pathOf = -1
      let pathIx: TrailIndex | null = null
      let pathInfo = { m: 0, segs: 0 }
      const showAllTrail = (on: boolean) => {
        for (const id of ['trail', 'trail-casing']) {
          if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
        }
      }
      const clearTrailHover = () => {
        setTrailHover(null)
        if (pathOf < 0) return
        pathOf = -1
        showAllTrail(true)
        ;(m.getSource('trail-path') as GeoJSONSource | undefined)?.setData(EMPTY)
      }
      m.on('mousemove', 'trail-hit', (e) => {
        const f = e.features?.[0]
        const p = f?.properties
        if (!f || !p || live.current.tool !== 'select') return clearTrailHover()
        const ix = trailIx.current
        const id = Number(f.id)
        if (id !== pathOf || ix !== pathIx) {
          pathIx = ix
          pathOf = id
          const ids = trailPath(ix, id)
          pathInfo = { m: pathLengthM(ix, ids), segs: ids.length }
          ;(m.getSource('trail-path') as GeoJSONSource | undefined)?.setData({
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'MultiLineString',
              coordinates: ids.flatMap((i) => {
                const l = ix.lines[i]
                return l ? [[l.a, l.b]] : []
              }),
            },
          })
          showAllTrail(false)
        }
        // jalan di bawah kursor (kalau ada): nama, kode, batas kecepatan
        const pad = 8
        const road = m.queryRenderedFeatures(
          [
            [e.point.x - pad, e.point.y - pad],
            [e.point.x + pad, e.point.y + pad],
          ],
          { layers: ['road-fill'] },
        )[0]?.properties
        const box = m.getContainer()
        setTrailHover({
          n: Number(p.n),
          nu: Number(p.nu),
          units: String(p.units ?? ''),
          unitN: String(p.unitN ?? ''),
          fleets: String(p.fleets ?? ''),
          level: trafficLevel(Number(p.n), ix.maxN),
          road: road ? String(road.road ?? '') : '',
          roadName: road ? String(road.road_name ?? '') : '',
          speedKmh: road?.speed_limit_kmh != null ? Number(road.speed_limit_kmh) : null,
          pathM: pathInfo.m,
          pathSegs: pathInfo.segs,
          x: e.point.x,
          y: e.point.y,
          w: box.clientWidth,
          h: box.clientHeight,
        })
      })
      m.on('mouseleave', 'trail-hit', clearTrailHover)
      m.on('movestart', clearTrailHover)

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

  // request material aktif: garisnya berdenyut supaya beda dari processor biasa
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    return startUrgentPulse(m, 'ed-gf-urgent', geofences)
  }, [ready, geofences])

  // jalan yang digambar / titik STA manual
  // biome-ignore lint/correctness/useExhaustiveDependencies: redrawRoad baca ref
  useEffect(() => {
    if (tool !== 'road') roadCursor.current = null
    if (ready) redrawRoad()
  }, [ready, tool, props.roadDraft, props.roadSmooth, props.staPoint, roads])

  // jalan, simpul, STA dari DB (data baru = posisi way point sebenarnya: pratinjau seret dibuang)
  // biome-ignore lint/correctness/useExhaustiveDependencies: clearDrag cuma baca ref
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !roads) return
    if (nodeDrag.current && !dragNode.current) clearDrag()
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
    trailIx.current = indexTrail(trail)
    if (ready) (map.current?.getSource('trail') as GeoJSONSource | undefined)?.setData(trail ?? EMPTY)
    if (!trail) {
      setTrailHover(null)
      if (ready) (map.current?.getSource('trail-path') as GeoJSONSource | undefined)?.setData(EMPTY)
    }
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
    // pilih area kerja = kotak antrian-nya ikut tersorot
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

  // Area front/processor digeser di mode ubah bentuk: titik muat/buang di ujung jalan masuknya ikut pindah
  // sejauh titik tengah area, sama dengan yang dilakukan server saat simpan. Ini cuma pratinjau.
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawDrag dan clearDrag cuma baca ref
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const off = () => {
      if (nodeDrag.current?.area) clearDrag()
    }
    const sel = selectedId ? geofences?.features.find((f) => f.properties?.id === selectedId) : null
    const gp = sel?.properties
    const nodeId =
      gp && (gp.type === 'loading' || gp.type === 'dumping') ? (gp.nodeId as string | null) : null
    const shape = draft?.closed ? toPolygon(draft) : null
    if (!followRoadEnd || !sel || !nodeId || !shape || !roads) return off()
    const node = (roads.nodes.features as Feature<Point>[]).find((f) => f.properties?.id === nodeId)
    const segFs = (roads.segments.features as Feature<LineString>[]).filter(
      (f) => f.properties?.from_node === nodeId || f.properties?.to_node === nodeId,
    )
    // aturan sama dengan server: titik muat/buang atau simpul buntu
    const kind = node?.properties?.kind
    if (!node || !(kind === 'dump_point' || kind === 'loading_point' || segFs.length <= 1)) return off()
    // titik yang sudah di luar area (> 20 m dari bentuk tersimpan) tidak ditarik, sama dengan server
    if (
      pointToPolygonDistance(node.geometry.coordinates as LngLat, sel.geometry as Polygon | MultiPolygon, {
        units: 'meters',
      }) > STOP_NODE_MAX_M
    )
      return off()
    const [x0, y0] = centerOfMass(sel.geometry as never).geometry.coordinates as LngLat
    const [x1, y1] = centerOfMass(shape as never).geometry.coordinates as LngLat
    const dx = x1 - x0
    const dy = y1 - y0
    if (Math.hypot(dx, dy) <= 1e-5) return off()
    const origin = node.geometry.coordinates as LngLat
    if (nodeDrag.current?.id !== nodeId) {
      clearDrag()
      nodeDrag.current = {
        id: nodeId,
        color: typeof node.properties?.color === 'string' ? node.properties.color : null,
        origin,
        segs: segFs.map((f) => ({
          coords: f.geometry.coordinates as LngLat[],
          from: f.properties?.from_node === nodeId,
          to: f.properties?.to_node === nodeId,
        })),
        area: true,
        raf: 0,
        clearAt: null,
      }
    }
    drawDrag([origin[0] + dx, origin[1] + dy], true)
  }, [ready, draft, selectedId, geofences, roads, followRoadEnd])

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
      tool === 'sign' ||
      tool === 'waypoint' ||
      tool === 'dispo'
        ? 'crosshair'
        : ''
    const vis = tool === 'route' || tool === 'waypoint' || nodesDraggable ? 'visible' : 'none'
    m.setLayoutProperty('ed-nodes', 'visibility', vis)
    m.setLayoutProperty('ed-nodes-picked', 'visibility', vis)
    m.setLayoutProperty('ed-nodes-label', 'visibility', vis)
    m.setLayoutProperty('ed-gf-fill', 'visibility', tool === 'route' ? 'none' : 'visible')
    m.setLayoutProperty('ed-gf-line', 'visibility', tool === 'route' ? 'none' : 'visible')
    m.setLayoutProperty('ed-gf-urgent', 'visibility', tool === 'route' ? 'none' : 'visible')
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

  // engsel ruas terpilih: data baru (atau ganti ruas) = gambar dari data, pratinjau kiriman dibuang
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawReshape cuma baca ref
  useEffect(() => {
    if (!ready || vtx.current) return
    vtxPending.current = false
    drawReshape(reshapeRoad?.coords ?? null, false)
  }, [ready, reshapeRoad])

  // simpul terpilih (rute: asal/waypoint/tujuan, Road: way point terpilih) pindah ke layer besar
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const has: ExpressionSpecification = ['in', ['get', 'id'], ['literal', routeNodes ?? []]]
    // persimpangan tetap titik persimpangan (ed-junction), bukan hexagon ujung road; di tab Rute semua
    // simpul hexagon supaya asal/waypoint/tujuan terpilih terlihat sama
    if (tool === 'route') {
      m.setFilter('ed-nodes', ['!', has])
      m.setFilter('ed-nodes-picked', has)
    } else {
      const notJunction: ExpressionSpecification = ['!', IS_INTERSECTION]
      m.setFilter('ed-nodes', ['all', notJunction, ['!', has]])
      m.setFilter('ed-nodes-picked', ['all', notJunction, has])
    }
  }, [ready, routeNodes, tool])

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
      <TrailHoverCard />
    </div>
  )
}

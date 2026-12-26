'use client'

import type { ActiveBasemap } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { bbox } from '@turf/turf'
import type { Feature, Geometry, MultiPolygon, Point, Polygon } from 'geojson'
import {
  Circle,
  Eye,
  FileUp,
  Hexagon,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Route as RouteIcon,
  Search,
  Signpost,
  Spline,
  Square,
  Undo2,
} from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SiteLink as Link } from '@/components/site-link'
import { EmptyState, ErrorState, LoadingRows, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useMaterials } from '@/lib/materials'
import { type TrailHours, useGeofences, useRoads, useSiteMeta, useTrail } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { useSitePathname } from '@/lib/site-router'
import { useStored } from '@/lib/use-stored'
import { useUnsavedGuard } from '@/lib/use-unsaved-guard'
import { cn } from '@/lib/utils'
import { BasemapPanel } from './basemap-panel'
import { type Draft, draftFromFeature, stopNodeOptions, toPolygon } from './draw'
import { DxfImportPanel, useDxfImport } from './dxf-import'
import { EditorMap, type Tool } from './editor-map'
import { GeofenceForm, type GfForm, loadMinOf, targetValueOf } from './geofence-form'
import { GeofenceInfo } from './geofence-info'
import * as hist from './history'
import { GF_TYPE_DOT, GF_TYPE_LABEL, GF_TYPES, type GfProps } from './labels'
import { ListGroup, useCollapsed } from './list-group'
import { MapLayers, TrailButton } from './map-layers'
import { notify } from './notify'
import { OverlayPanel, useOverlayImport } from './overlay-panel'
import { RoadDrawBar, RoadList, RoadPanel, useRoadEditor } from './road-panel'
import { RouteList, RoutePanel, useRouteEditor } from './route-panel'
import { SignList, SignPanel, useSignEditor } from './sign-panel'
import { StaList, StaPanel, useStaEditor } from './sta-panel'
import { useWaypointEditor, WaypointAddBar, WaypointPanel } from './waypoint-panel'

type Tab = 'geofence' | 'road' | 'sta' | 'route' | 'map'
/** `parentId`: sedang menggambar kotak antrian untuk area kerja itu */
type Mode =
  | { kind: 'idle' }
  | { kind: 'new'; parentId?: string }
  | { kind: 'edit'; id: string; shape: boolean }

const EMPTY_FORM: GfForm = {
  name: '',
  type: 'restricted',
  speedLimitKmh: '',
  materialCode: '',
  loadMin: '',
  haulType: '',
  isActive: true,
  urgent: false,
  targetUnit: 'rit',
  targetValue: '',
  moveRoadEnd: true,
  stopNode: '',
}

function formFrom(p: GfProps): GfForm {
  return {
    name: p.name,
    type: p.type,
    speedLimitKmh: p.speedLimitKmh == null ? '' : String(p.speedLimitKmh),
    materialCode: p.materialCode ?? '',
    loadMin: p.loadMin != null ? String(p.loadMin) : '',
    haulType: p.haulType ?? '',
    isActive: p.isActive,
    urgent: p.urgent === true,
    targetUnit: p.urgentTarget?.unit ?? 'rit',
    targetValue: p.urgentTarget ? String(p.urgentTarget.value) : '',
    moveRoadEnd: true,
    stopNode: p.nodeManual ? (p.nodeId ?? '') : '',
  }
}

type SaveResult = {
  id: string
  destinationId?: string | null
  updatedAt?: string
  /** titik henti pindah: fleet aktif yang rutenya dihitung ulang */
  fleets?: { updated: string[]; failed: { fleetId: string; reason: string }[] }
}

/** shortcut peta diabaikan saat mengetik atau saat dialog (konfirmasi) terbuka */
const TYPING = 'input, select, textarea, [role="dialog"], [role="alertdialog"]'

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/**
 * Menu Site Editor: View (`/site`, kunci geofences) dan Editor view (`/site/editor`, kunci site_editor). Dipasang di
 * layout, jadi posisi peta, tab, dan pilihan tetap saat pindah tampilan. Akses tiap alamat dicek `proxy.ts` dan API.
 */
export function EditorView({ canSwitch }: { canSwitch: boolean }) {
  const viewer = useReadOnly()
  const pathname = useSitePathname()
  const readOnly = viewer || !pathname.startsWith('/site/editor')
  const qc = useQueryClient()
  const meta = useSiteMeta()
  const gfq = useGeofences()
  const roads = useRoads()
  const [tab, setTab] = useState<Tab>('geofence')
  const [tool, setTool] = useState<Tool>('select')
  const [mode, setMode] = useState<Mode>({ kind: 'idle' })
  // peta diperluas: panel kiri + kanan disembunyikan (tetap terpasang supaya isian tidak hilang)
  const [wide, setWide] = useStored('fms:site-editor-wide', false)
  // mulai gambar/ubah geofence butuh form di panel kanan: panel muncul lagi sendiri
  useEffect(() => {
    if (mode.kind !== 'idle') setWide(false)
  }, [mode.kind, setWide])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  /** undo/redo bentuk geofence yang sedang digambar atau diubah; dikosongkan tiap ganti geofence/mode */
  const [shapeHist, setShapeHist] = useState(hist.emptyHistory<Draft | null>())
  /** undo way point yang sudah tersimpan: posisi sebelum digeser (terbaru di belakang) */
  const nodeUndo = useRef<
    (
      | { kind: 'node'; id: string; from: [number, number] }
      | { kind: 'seg'; id: string; coords: [number, number][] }
    )[]
  >([])
  const [form, setForm] = useState<GfForm>(EMPTY_FORM)
  // versi geofence saat form dibuka: dikirim saat simpan, server menolak 409 kalau admin lain sudah mengubahnya
  const [version, setVersion] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<{ bbox: [number, number, number, number]; key: string } | null>(null)
  const route = useRouteEditor()
  const road = useRoadEditor(roads)
  const wp = useWaypointEditor(roads)
  const sta = useStaEditor()
  const sign = useSignEditor()
  const dxf = useDxfImport()
  // pratinjau DXF datang: peta zoom ke titik-titiknya (kecuali semua di luar site)
  const dxfData = dxf.preview.data
  useEffect(() => {
    if (!dxfData || dxfData.outside || dxfData.rows.length === 0) return
    const lons = dxfData.rows.map((r) => r.lon)
    const lats = dxfData.rows.map((r) => r.lat)
    setFocus({
      bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
      key: `dxf-${Date.now()}`,
    })
  }, [dxfData])
  const overlay = useOverlayImport(meta.data?.center)
  // pratinjau desain pit datang: peta zoom ke kotaknya, juga saat di luar site (ditandai kotak merah)
  const overlayData = overlay.preview.data
  useEffect(() => {
    if (overlayData) setFocus({ bbox: overlayData.bounds, key: `design-${Date.now()}` })
  }, [overlayData])
  const viewBounds = useCallback(
    (b: [number, number, number, number]) => setFocus({ bbox: b, key: `view-${Date.now()}` }),
    [],
  )
  // peta upload yang sedang dilihat di tab Peta (cuma di editor ini, peta aktif tidak berubah)
  const [basemapPreview, setBasemapPreview] = useState<ActiveBasemap | null>(null)
  const [showSta, setShowSta] = useState(true)
  const [showSigns, setShowSigns] = useState(true)
  const [showDesign, setShowDesign] = useState(true)
  // jejak hauler cuma di Site Editor (API butuh site_editor)
  const [trailHours, setTrailHours] = useState<TrailHours>(0)
  const [trailFleet, setTrailFleet] = useState('')
  const trail = useTrail(trailHours, trailFleet, !readOnly)

  const features = useMemo(() => (gfq.data?.features ?? []) as Feature<Geometry, GfProps>[], [gfq.data])
  const selected = features.find((f) => f.properties.id === selectedId) ?? null
  const gfGroups = useCollapsed('geofence', selected?.properties.type, false)
  // legenda cuma memuat tipe geofence yang benar-benar ada di peta
  const gfTypes = useMemo(
    () => GF_TYPES.filter((t) => features.some((f) => f.properties.type === t)),
    [features],
  )
  const inactiveRoads = useMemo(
    () => (roads.data?.segments.features ?? []).some((f) => f.properties?.is_active === false),
    [roads.data],
  )
  const materialList = useMaterials().data?.materials
  // material aktif urut sort, plus nilai geofence ini kalau materialnya sudah nonaktif (supaya tidak hilang diam-diam)
  const materials = useMemo(() => {
    const list = [...(materialList ?? [])].sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code))
    return list
      .filter((m) => m.isActive || m.code === form.materialCode)
      .map((m) => ({ code: m.code, name: m.isActive ? m.name : tr('{0} (nonaktif)', m.name) }))
  }, [materialList, form.materialCode])

  // garis/polygon: fitBounds, titik: flyTo (EditorMap memilih dari bentuk bbox)
  const zoomTo = useCallback((g: Feature | Geometry) => {
    const b = bbox(g) as [number, number, number, number]
    setFocus({ bbox: b, key: `zoom-${Date.now()}` })
  }, [])

  const reset = useCallback(() => {
    setMode({ kind: 'idle' })
    setDraft(null)
    setTool('select')
  }, [])

  const select = useCallback(
    (id: string | null, zoom = false) => {
      setSelectedId(id)
      setDraft(null)
      setTool('select')
      const f = features.find((x) => x.properties.id === id)
      if (!f) {
        setMode({ kind: 'idle' })
        return
      }
      setMode({ kind: 'edit', id: f.properties.id, shape: false })
      setForm(formFrom(f.properties))
      setVersion(f.properties.updatedAt ?? null)
      if (zoom) zoomTo(f)
    },
    [features, zoomTo],
  )

  // `?zone=<id>` (dari Cari cepat): pilih dan zoom ke geofence itu sekali per nilai, setelah data dimuat
  const zoneParam = useSearchParams().get('zone')
  const appliedZone = useRef<string | null>(null)
  useEffect(() => {
    if (!zoneParam || appliedZone.current === zoneParam || features.length === 0) return
    appliedZone.current = zoneParam
    select(zoneParam, true)
  }, [zoneParam, features, select])

  const startNew = (
    shape: 'polygon' | 'circle' | 'rect' | 'pencil' | 'dispo',
    parent?: GfProps,
    pkg: 'loading' | 'dumping' = 'dumping',
  ) => {
    setSelectedId(null)
    setDraft(null)
    // pensil dipakai untuk infra: tipenya langsung Fasilitas, masih bisa diganti di form.
    // satu paket (Loading point / Dumping point): lingkaran area kerja dengan nama berurutan, kotak
    // destination dibuat server dari road masuk saat disimpan
    const pkgNo = features.filter((f) => f.properties.type === pkg).length + 1
    setForm(
      parent
        ? { ...EMPTY_FORM, name: tr('Antrian {0}', parent.name), type: 'destination' }
        : shape === 'pencil'
          ? { ...EMPTY_FORM, type: 'facility' }
          : shape === 'dispo'
            ? {
                ...EMPTY_FORM,
                type: pkg,
                name: pkg === 'loading' ? tr('Loading point {0}', pkgNo) : tr('Dumping point {0}', pkgNo),
              }
            : EMPTY_FORM,
    )
    setMode(parent ? { kind: 'new', parentId: parent.id } : { kind: 'new' })
    setTool(shape)
  }
  const nameOf = (id: string | null | undefined) =>
    features.find((f) => f.properties.id === id)?.properties.name ?? null
  const destinationOf = (id: string | null | undefined) =>
    features.find((f) => f.properties.type === 'destination' && f.properties.parentId === id) ?? null

  // ganti geofence, mulai baru, atau selesai/batal: riwayat bentuk mulai dari nol
  const histKey = mode.kind === 'edit' ? `edit:${mode.id}:${mode.shape}` : mode.kind
  // biome-ignore lint/correctness/useExhaustiveDependencies: dipicu histKey saja
  useEffect(() => {
    setShapeHist(hist.emptyHistory())
  }, [histKey])

  const stepShape = useCallback((before: Draft | null) => setShapeHist((h) => hist.record(h, before)), [])
  /** Undo/redo bentuk. Bentuk yang kembali belum tertutup = alat gambar polygon lagi. */
  const travelShape = useCallback(
    (dir: 'undo' | 'redo') => {
      const r = dir === 'undo' ? hist.undo(shapeHist, draft) : hist.redo(shapeHist, draft)
      if (!r) return
      setShapeHist(r.h)
      setDraft(r.value)
      if (r.value?.shape === 'polygon' && !r.value.closed && tool === 'edit') setTool('polygon')
    },
    [shapeHist, draft, tool],
  )

  // bentuk baru selesai digambar: pindah ke alat edit supaya titik bisa langsung dirapikan
  useEffect(() => {
    if (
      draft?.closed &&
      (tool === 'polygon' || tool === 'circle' || tool === 'rect' || tool === 'pencil' || tool === 'dispo')
    )
      setTool('edit')
  }, [draft, tool])

  // keyboard: Esc batal gambar/edit, Enter tutup polygon
  useEffect(() => {
    if (tab !== 'geofence' || readOnly) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest(TYPING)) return
      if (e.key === 'Escape' && mode.kind !== 'idle') {
        if (mode.kind === 'new') reset()
        else select(null)
      }
      if (e.key === 'Enter' && draft?.shape === 'polygon' && !draft.closed && draft.ring.length >= 3)
        setDraft({ ...draft, closed: true })
      const h = hist.historyKey(e)
      if (h) {
        e.preventDefault()
        travelShape(h)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, mode, draft, reset, select, readOnly, travelShape])

  const invalidate = () => qc.invalidateQueries({ queryKey: ['geofences'] })

  // calon titik henti truk: simpul road di dalam/dekat area tersimpan (disembunyikan selama bentuk diubah)
  const stopOptions = useMemo(() => {
    const t = selected?.properties.type
    if (mode.kind !== 'edit' || draft || !selected || (t !== 'loading' && t !== 'dumping') || form.type !== t)
      return null
    const nodes = (roads.data?.nodes.features ?? []).map((f) => ({
      id: String(f.properties?.id ?? f.id),
      name: String(f.properties?.name ?? ''),
      coordinates: (f.geometry as Point).coordinates as [number, number],
    }))
    return stopNodeOptions(selected.geometry as Polygon | MultiPolygon, nodes)
  }, [mode.kind, draft, selected, form.type, roads.data])

  const save = useMutation({
    mutationFn: async (confirmRoute: boolean) => {
      // kotak antrian: cuma nama, status, dan bentuk (tipe dan area kerja terkunci di server)
      const body: Record<string, unknown> =
        form.type === 'destination'
          ? { name: form.name.trim(), isActive: form.isActive }
          : {
              name: form.name.trim(),
              type: form.type,
              speedLimitKmh: form.speedLimitKmh ? Number(form.speedLimitKmh) : null,
              materialCode:
                form.type === 'loading' || form.type === 'dumping' ? form.materialCode || null : null,
              ...(form.type === 'loading' ? { loadMin: loadMinOf(form.loadMin) } : {}),
              ...(form.type === 'dumping' ? { haulType: form.haulType || null } : {}),
              isActive: form.isActive,
              urgent: form.type === 'dumping' ? form.urgent : false,
              ...(form.type === 'dumping'
                ? {
                    urgentTarget:
                      form.urgent && targetValueOf(form.targetValue) !== null
                        ? { unit: form.targetUnit, value: targetValueOf(form.targetValue) }
                        : null,
                  }
                : {}),
            }
      if (mode.kind === 'new' && mode.parentId) {
        body.type = 'destination'
        body.parentId = mode.parentId
      }
      if (draft) {
        body.geometry = toPolygon(draft)
        body.shape =
          draft.shape === 'circle'
            ? { kind: 'circle', center: draft.center, radiusM: Math.round(draft.radiusM) }
            : { kind: 'polygon' }
        if (mode.kind === 'edit' && (form.type === 'loading' || form.type === 'dumping'))
          body.moveRoadEnd = form.moveRoadEnd
      }
      if (mode.kind === 'new') return api<SaveResult>('/api/site/geofences', { method: 'POST', json: body })
      if (mode.kind === 'edit') {
        if (version) body.expectUpdatedAt = version
        // titik henti cuma dikirim kalau diganti (null = kembali otomatis)
        if (stopOptions && selected && form.stopNode !== formFrom(selected.properties).stopNode)
          body.nodeId = form.stopNode || null
        if (confirmRoute) body.confirmRouteChange = true
        return api<SaveResult>(`/api/site/geofences/${mode.id}`, { method: 'PATCH', json: body })
      }
      throw new Error('Tidak ada yang disimpan')
    },
    onSuccess: async (r) => {
      notify.success(tr('{0} disimpan dan langsung berlaku', r.id))
      // area kerja baru tanpa jalan yang memotong: kotak antrian harus digambar manual
      if (r.destinationId === null)
        notify.warning(tr('Belum ada road yang memotong area ini. Gambar kotak antrian manual.'))
      if (r.fleets?.updated.length) {
        notify.success(tr('Rute fleet {0} dihitung ulang', r.fleets.updated.join(', ')))
        void qc.invalidateQueries({ queryKey: ['fleet-setting'] })
      }
      for (const f of r.fleets?.failed ?? []) notify.warning(`${f.fleetId}: ${f.reason}`)
      await invalidate()
      setVersion(r.updatedAt ?? null)
      setSelectedId(r.id)
      setDraft(null)
      setTool('select')
      setMode({ kind: 'edit', id: r.id, shape: false })
    },
    onError: (e) => {
      // titik henti pindah dan fleet aktif bertruk ikut dihitung ulang: minta konfirmasi, lalu kirim ulang
      if (e instanceof ApiError && e.code === 'GEOFENCE_ROUTE_CONFIRM') {
        void confirm({
          title: tr('Hitung ulang rute fleet?'),
          message: e.message,
          confirmLabel: tr('Simpan dan kirim perintah'),
          onConfirm: () => save.mutateAsync(true),
        })
        return
      }
      notify.error(errMsg(e, tr('Gagal menyimpan geofence')))
    },
  })

  /**
   * Way point digeser: server memindah simpul, ujung ruas yang menempel, dan menghitung ulang rute.
   * Posisi baru datang dari refetch, bukan dari state klien, supaya tidak ada dua sumber posisi.
   */
  const moveNode = useMutation({
    mutationFn: (v: { id: string; lonlat: [number, number]; confirmRoute?: boolean }) =>
      api<{ id: string }>(`/api/site/road-nodes/${v.id}`, {
        method: 'PATCH',
        json: {
          lon: v.lonlat[0],
          lat: v.lonlat[1],
          ...(v.confirmRoute ? { confirmRouteChange: true } : {}),
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roads'] })
    },
    onError: (e) => {
      // rute fleet aktif: konfirmasi diurus dropNode
      if (e instanceof ApiError && e.code === 'NODE_ROUTE_CONFIRM') return
      notify.error(errMsg(e, tr('Gagal memindah way point')))
    },
  })
  /** Way point dilepas di peta. false = batal atau gagal, supaya peta membuang pratinjau seretnya. */
  const dropNode = async (id: string, lonlat: [number, number], undoing = false): Promise<boolean> => {
    // posisi sebelum digeser, untuk Urungkan
    const was = roads.data?.nodes.features.find((f) => f.properties?.id === id)?.geometry as Point | undefined
    const done = (): true => {
      if (undoing) notify.success(tr('Way point dikembalikan'))
      else {
        if (was)
          nodeUndo.current = [
            ...nodeUndo.current,
            { kind: 'node' as const, id, from: was.coordinates as [number, number] },
          ].slice(-20)
        notify.successAction(tr('Way point dipindah'), tr('Urungkan'), () => void undoNodeMove())
      }
      return true
    }
    try {
      await moveNode.mutateAsync({ id, lonlat })
      return done()
    } catch (e) {
      // rute fleet aktif ikut dihitung ulang: minta konfirmasi, lalu kirim ulang
      if (!(e instanceof ApiError && e.code === 'NODE_ROUTE_CONFIRM')) return false
      let moved = false
      await confirm({
        title: tr('Hitung ulang rute fleet?'),
        message: e.message,
        confirmLabel: tr('Pindah dan kirim perintah'),
        onConfirm: async () => {
          await moveNode.mutateAsync({ id, lonlat, confirmRoute: true })
          moved = true
        },
      })
      return moved ? done() : false
    }
  }
  /** Way point terakhir yang digeser balik ke posisi sebelumnya (lewat jalur geser yang sama). */
  const undoNodeMove = async () => {
    const last = nodeUndo.current.at(-1)
    if (!last) return
    nodeUndo.current = nodeUndo.current.slice(0, -1)
    const ok =
      last.kind === 'node'
        ? await dropNode(last.id, last.from, true)
        : await reshapeRoad(last.id, last.coords, true)
    if (!ok) nodeUndo.current = [...nodeUndo.current, last]
  }

  /** Engsel ruas digeser/dihapus di peta: simpan garis baru (konfirmasi kalau rute fleet aktif lewat sini). */
  const reshapeRoad = async (id: string, coords: [number, number][], undoing = false): Promise<boolean> => {
    const was = road.segments.find((s) => s.properties.id === id)?.geometry.coordinates as
      | [number, number][]
      | undefined
    const send = (confirmRouteChange: boolean) =>
      api<{ id: string }>(`/api/site/roads/${id}`, {
        method: 'PATCH',
        json: { coordinates: coords, ...(confirmRouteChange ? { confirmRouteChange: true } : {}) },
      })
    const done = async (): Promise<true> => {
      await qc.invalidateQueries({ queryKey: ['roads'] })
      void qc.invalidateQueries({ queryKey: ['routes'] })
      if (undoing) notify.success(tr('Road dikembalikan'))
      else {
        if (was)
          nodeUndo.current = [...nodeUndo.current, { kind: 'seg' as const, id, coords: was }].slice(-20)
        notify.successAction(tr('Titik road digeser'), tr('Urungkan'), () => void undoNodeMove())
      }
      return true
    }
    try {
      await send(false)
      return await done()
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'ROAD_ROUTE_CONFIRM')) {
        notify.error(errMsg(e, tr('Gagal mengubah road')))
        return false
      }
      let moved = false
      await confirm({
        title: tr('Hitung ulang rute fleet?'),
        message: e.message,
        confirmLabel: tr('Simpan dan kirim perintah'),
        onConfirm: async () => {
          await send(true)
          moved = true
        },
      })
      return moved ? await done() : false
    }
  }
  const reshapeTarget = useMemo(() => {
    const s = road.selected
    if (tab !== 'road' || readOnly || road.drawing || !s) return null
    return { id: s.properties.id, coords: s.geometry.coordinates as [number, number][] }
  }, [tab, readOnly, road.drawing, road.selected])
  // dipanggil dari pendengar keyboard tanpa memasang ulang pendengarnya tiap render
  const undoNodeRef = useRef(undoNodeMove)
  undoNodeRef.current = undoNodeMove

  const toggle = useMutation({
    mutationFn: (v: { id: string; isActive: boolean }) =>
      api<{ updatedAt?: string }>(`/api/site/geofences/${v.id}`, {
        method: 'PATCH',
        json: { isActive: v.isActive },
      }),
    onSuccess: (r, v) => {
      notify.success(`${v.id} ${v.isActive ? 'diaktifkan' : 'dinonaktifkan'}`)
      void invalidate()
      if (selectedId === v.id) {
        setForm((f) => ({ ...f, isActive: v.isActive }))
        setVersion(r.updatedAt ?? null)
      }
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal mengubah status geofence'))),
  })

  const rebuild = useMutation({
    mutationFn: (id: string) =>
      api<{ id: string }>(`/api/site/geofences/${id}/destination`, { method: 'POST' }),
    onSuccess: (r) => {
      notify.success(tr('{0} dibuat ulang dari road masuk', r.id))
      void invalidate()
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal membuat ulang kotak antrian'))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/geofences/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => {
      notify.success(tr('{0} dihapus', id))
      void invalidate()
      select(null)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menghapus geofence'))),
  })

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? features.filter(
          (f) => f.properties.name.toLowerCase().includes(q) || f.properties.id.toLowerCase().includes(q),
        )
      : features
    return GF_TYPES.map((t) => ({ type: t, items: list.filter((f) => f.properties.type === t) })).filter(
      (g) => g.items.length > 0,
    )
  }, [features, query])

  // belum disimpan: pindah tampilan atau menu minta konfirmasi dulu
  const formDirty =
    mode.kind === 'new' ||
    draft !== null ||
    (mode.kind === 'edit' &&
      selected !== null &&
      JSON.stringify(form) !== JSON.stringify(formFrom(selected.properties)))
  const dirty =
    !readOnly &&
    (formDirty ||
      road.drawing ||
      sta.placing ||
      sign.placing ||
      route.creating ||
      dxf.open ||
      overlayData != null)
  const stopEditing = () => {
    setBasemapPreview(null)
    if (tab === 'map') return switchTab('geofence')
    select(mode.kind === 'edit' ? mode.id : null)
    if (road.drawing) road.cancel()
    if (wp.adding) wp.cancel()
    if (sta.placing) sta.cancel()
    if (sign.placing) sign.cancel()
    if (route.creating) route.cancel()
    dxf.close()
    overlay.reset()
  }
  const guard = useUnsavedGuard(dirty, stopEditing)
  const { pendingHref } = guard
  // biome-ignore lint/correctness/useExhaustiveDependencies: satu dialog per link yang ditahan
  useEffect(() => {
    if (pendingHref === null) return
    void confirm({
      title: tr('Buang perubahan?'),
      message: tr('Gambar atau isian yang belum disimpan akan hilang.'),
      confirmLabel: tr('Buang perubahan'),
      cancelLabel: tr('Tetap di sini'),
    }).then((ok) => (ok ? guard.leave() : guard.stay()))
  }, [pendingHref])
  // masuk View (tombol, link lain, atau Back browser): alat edit yang masih terbuka ditutup
  const wasEditing = useRef(!readOnly)
  // biome-ignore lint/correctness/useExhaustiveDependencies: dipicu pindah tampilan saja
  useEffect(() => {
    if (readOnly && wasEditing.current) stopEditing()
    wasEditing.current = !readOnly
  }, [readOnly])

  const switchTab = (t: Tab) => {
    setTab(t)
    reset()
    setSelectedId(null)
    setTool(t === 'route' ? 'route' : 'select')
    road.select(null)
    wp.select(null)
    wp.cancel()
    sta.select(null)
    sign.select(null)
    dxf.close()
    overlay.reset()
  }

  // alat peta per tab: jalan digambar / titik STA ditaruh, selain itu alat geofence/rute
  const mapTool: Tool =
    tab === 'road'
      ? road.drawing && !road.finished
        ? 'road'
        : wp.adding
          ? 'waypoint'
          : 'select'
      : tab === 'sta'
        ? sign.placing
          ? 'sign'
          : sta.placing
            ? 'sta'
            : 'select'
        : tool

  // Jalan: Enter selesai menggambar, Esc batal; STA: Esc batal
  useEffect(() => {
    if ((tab !== 'road' && tab !== 'sta') || readOnly) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest(TYPING)) return
      // Enter di tombol (mis. sakelar Lengkung halus) milik tombol itu, bukan selesai menggambar
      if (tab === 'road' && e.key === 'Enter' && !(e.target as HTMLElement).closest('button, a'))
        road.finish()
      // Ctrl+Z di tab Road: buang titik road yang sedang digambar, kalau tidak sedang menggambar
      // kembalikan way point terakhir yang digeser
      if (tab === 'road' && hist.historyKey(e) === 'undo') {
        e.preventDefault()
        if (!road.undoPoint()) void undoNodeRef.current()
      }
      if (e.key === 'Escape') {
        if (tab === 'road' && road.drawing) road.cancel()
        if (tab === 'road' && wp.adding) wp.cancel()
        if (tab === 'sta' && sta.placing) sta.cancel()
        if (tab === 'sta' && sign.placing) sign.cancel()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, readOnly, road, wp, sta, sign])

  // ruas dipilih di daftar: peta zoom ke ruas itu (dipilih dari klik peta: peta tidak digeser)
  const roadSel = road.selected
  const roadFromMap = useRef(false)
  useEffect(() => {
    if (roadSel && !roadFromMap.current) zoomTo(roadSel)
    roadFromMap.current = false
  }, [roadSel, zoomTo])
  const pickRoadOnMap = (id: string) => {
    // ruas yang sama tidak memicu efek di atas, jadi tanda hanya dipasang kalau pilihan berubah
    roadFromMap.current = id !== road.selectedId
    if (tab !== 'road') switchTab('road')
    wp.select(null)
    road.select(id)
  }
  // daftar rambu, STA, dan rute: pilih lalu terbang ke item itu
  const zoomToSign = (id: string | null) => {
    const f = roads.data?.signs.features.find((x) => x.properties?.id === id)
    if (f) zoomTo(f)
  }
  const zoomToSta = (id: string | null) => {
    const s = sta.list.data?.find((x) => x.id === id)
    if (s) zoomTo({ type: 'Point', coordinates: [s.lon, s.lat] })
  }
  const selectRoute = (id: string) => {
    route.select(id)
    const g = route.routes.data?.find((r) => r.id === id)?.geometry
    if (g) zoomTo(g)
  }

  // fitur terpilih di tab aktif, diberi sorotan berdenyut di peta
  const routeSel = route.selected
  const signSelId = sign.selectedId
  const staSel = sta.selected
  const wpSel = wp.selected
  const highlight = useMemo((): Feature | Geometry | null => {
    if (tab === 'geofence') return selected
    if (tab === 'road') return wpSel ?? roadSel
    if (tab === 'route') return routeSel?.geometry ?? null
    if (signSelId) return roads.data?.signs.features.find((f) => f.properties?.id === signSelId) ?? null
    return staSel ? { type: 'Point', coordinates: [staSel.lon, staSel.lat] } : null
  }, [tab, selected, roadSel, wpSel, routeSel, signSelId, staSel, roads.data])

  const editingShape = mode.kind === 'edit' && mode.shape

  /** Mulai ubah bentuk geofence terpilih (tombol Ubah bentuk, atau tekan-tarik di peta). Draft-nya, null = tidak bisa. */
  const beginShapeEdit = (): Draft | null => {
    if (!selected || mode.kind !== 'edit' || readOnly) return null
    // sudah sedang ubah bentuk: pakai draft yang ada, jangan ditimpa bentuk tersimpan
    if (mode.shape && draft) return draft
    const d = draftFromFeature(selected.geometry as never, selected.properties.shape)
    if (!d) return null
    setDraft(d)
    setMode({ ...mode, shape: true })
    setTool('edit')
    return d
  }

  return (
    <div
      className={cn(
        'absolute inset-0 grid grid-rows-[auto_minmax(0,1fr)] bg-bg',
        wide ? 'grid-cols-[minmax(0,1fr)]' : 'grid-cols-[300px_minmax(0,1fr)_340px]',
      )}
    >
      {/* bar atas */}
      <div className="col-span-full flex flex-wrap items-end gap-x-4 border-b border-line px-4 pt-3">
        <div className="pb-3">
          <h1 className="text-title font-semibold text-ink">{tr('Site Editor')}</h1>
          <p className="text-dense text-ink-2">
            {readOnly
              ? tr('Peta site, geofence, dan rute. Mode lihat.')
              : tr('Perubahan langsung berlaku untuk hitungan ritase, overspeed, dan zona.')}
          </p>
        </div>
        {canSwitch && !viewer ? (
          <nav
            aria-label={tr('Tampilan Site Editor')}
            className="mb-3 ml-auto flex gap-0.5 self-center rounded-control bg-surface-2 p-0.5"
          >
            <ViewLink href="/site" active={readOnly}>
              <Eye />
              {tr('View')}
            </ViewLink>
            <ViewLink href="/site/editor" active={!readOnly}>
              <Pencil />
              {tr('Editor view')}
            </ViewLink>
          </nav>
        ) : null}
      </div>

      {/* kiri: tab di atas kolom yang isinya diaturnya (daftar kiri + panel kanan) */}
      <aside className={cn('flex min-h-0 flex-col border-r border-line bg-surface-1', wide && 'hidden')}>
        <Tabs
          value={tab}
          onValueChange={(v) => switchTab(v as Tab)}
          activationMode="manual"
          className="border-b border-line-subtle px-1.5 py-2"
        >
          <TabsList
            aria-label={tr('Jenis editor')}
            className={cn(
              'grid w-full gap-0 p-0.5 group-data-[orientation=horizontal]/tabs:h-auto',
              readOnly ? 'grid-cols-4' : 'grid-cols-5',
            )}
          >
            {(
              [
                ['geofence', 'Geofence', Hexagon],
                ['road', tr('Road'), Spline],
                ['sta', tr('Rambu & STA'), Signpost],
                ['route', tr('Rute'), RouteIcon],
                // peta dasar & desain pit: API khusus site_editor, tidak ada di mode lihat
                ...(readOnly ? [] : ([['map', tr('Peta'), MapIcon]] as const)),
              ] as const
            ).map(([k, label, Icon]) => (
              <TabsTrigger
                key={k}
                value={k}
                className="h-full min-w-0 flex-col justify-start gap-0.5 px-0 py-1.5 text-label tracking-tight whitespace-normal data-[state=active]:bg-accent data-[state=active]:text-accent-ink"
              >
                <Icon aria-hidden />
                {/* lebar tab sama: label panjang (Rambu & STA) turun ke baris kedua, tidak terpotong */}
                <span className="max-w-full text-center leading-tight">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tab === 'geofence' ? (
          <>
            <div className="flex flex-col gap-2 border-b border-line-subtle p-3">
              <div className={cn('flex flex-wrap gap-2', readOnly && 'hidden')}>
                <Button size="sm" className="flex-1" onClick={() => startNew('polygon')}>
                  <Plus />
                  Polygon
                </Button>
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => startNew('circle')}>
                  <Plus />
                  {tr('Lingkaran')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  title={tr('Tarik dari sudut ke sudut, sudutnya siku')}
                  onClick={() => startNew('rect')}
                >
                  <Square />
                  {tr('Persegi')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  title={tr('Gambar bebas, untuk workshop, pit stop, fuel station, dan infra lain')}
                  onClick={() => startNew('pencil')}
                >
                  <Pencil />
                  {tr('Pensil')}
                </Button>
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-ink-3"
                  aria-hidden
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tr('Cari nama atau kode')}
                  aria-label={tr('Cari geofence')}
                  className="h-9 pl-8"
                />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {gfq.isPending ? (
                <div className="p-3">
                  <LoadingRows rows={8} />
                </div>
              ) : failed(gfq) ? (
                <div className="p-3">
                  <ErrorState message={gfq.error.message} onRetry={() => gfq.refetch()} />
                </div>
              ) : groups.length === 0 ? (
                <div className="p-3">
                  <EmptyState
                    title={query ? tr('Tidak ada yang cocok') : tr('Belum ada geofence')}
                    description={
                      query ? tr('Coba kata lain.') : tr('Gambar geofence baru dengan tombol di atas.')
                    }
                  />
                </div>
              ) : (
                groups.map((g) => (
                  <ListGroup
                    key={g.type}
                    label={GF_TYPE_LABEL[g.type]}
                    count={g.items.length}
                    open={gfGroups.isOpen(g.type)}
                    forceOpen={query.trim() !== ''}
                    onToggle={() => gfGroups.toggle(g.type)}
                    marker={
                      <span className={cn('size-2 shrink-0 rounded-full', GF_TYPE_DOT[g.type])} aria-hidden />
                    }
                  >
                    {g.items.map((f) => {
                      const p = f.properties
                      return (
                        <li
                          key={p.id}
                          className={cn(
                            'flex items-center gap-2 px-3 py-1.5',
                            selectedId === p.id ? 'bg-surface-3' : 'hover:bg-surface-2',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => select(p.id, true)}
                            className="min-w-0 flex-1 text-left"
                            aria-current={selectedId === p.id}
                          >
                            <span
                              className={cn(
                                'block truncate text-dense',
                                p.isActive ? 'text-ink' : 'text-ink-3',
                              )}
                            >
                              {p.name}
                            </span>
                            <span className="block truncate text-label text-ink-3">
                              {p.id}
                              {p.urgent ? tr(', request material') : ''}
                              {p.speedLimitKmh ? tr(', {0} km/jam', p.speedLimitKmh) : ''}
                              {p.isActive ? '' : tr(', nonaktif')}
                            </span>
                          </button>
                          {readOnly ? null : (
                            <Switch
                              size="sm"
                              checked={p.isActive}
                              disabled={toggle.isPending}
                              onCheckedChange={(v) => toggle.mutate({ id: p.id, isActive: v })}
                              aria-label={`${p.isActive ? tr('Nonaktifkan') : tr('Aktifkan')} ${p.name}`}
                            />
                          )}
                        </li>
                      )
                    })}
                  </ListGroup>
                ))
              )}
            </div>
          </>
        ) : tab === 'road' ? (
          <RoadList
            editor={{
              ...road,
              startNew: () => {
                wp.select(null)
                wp.cancel()
                road.startNew()
              },
              select: (id: string | null) => {
                wp.select(null)
                road.select(id)
              },
            }}
            readOnly={readOnly}
            onNewWaypoint={() => {
              road.select(null)
              if (road.drawing) road.cancel()
              wp.startAdd()
            }}
          />
        ) : tab === 'sta' ? (
          <StaList
            editor={{
              ...sta,
              startNew: () => {
                sign.select(null)
                dxf.close()
                sta.startNew()
              },
              select: (id) => {
                sign.select(null)
                dxf.close()
                sta.select(id)
                zoomToSta(id)
              },
            }}
            readOnly={readOnly}
            actions={
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    sta.select(null)
                    dxf.close()
                    sign.startNew()
                  }}
                >
                  <Plus />
                  {tr('Tambah rambu')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    sta.select(null)
                    sign.select(null)
                    dxf.start()
                  }}
                >
                  <FileUp />
                  {tr('Import DXF')}
                </Button>
              </>
            }
            top={
              <SignList
                editor={{
                  ...sign,
                  select: (id) => {
                    sta.select(null)
                    dxf.close()
                    sign.select(id)
                    zoomToSign(id)
                  },
                }}
                readOnly={readOnly}
              />
            }
          />
        ) : tab === 'map' ? (
          <BasemapPanel onView={viewBounds} preview={basemapPreview} onPreview={setBasemapPreview} />
        ) : (
          <RouteList editor={{ ...route, select: selectRoute }} readOnly={readOnly} />
        )}
      </aside>

      {/* peta: tampilan peta menempel di kiri peta (tidak menutupi peta), peta menyesuaikan lebar sendiri */}
      <div className="flex min-h-0 min-w-0">
        <MapLayers
          showSta={showSta}
          onSta={setShowSta}
          showSigns={showSigns}
          onSigns={setShowSigns}
          showDesign={showDesign}
          onDesign={setShowDesign}
          gfTypes={gfTypes}
          inactiveRoads={inactiveRoads}
          showRoute={tab === 'route' && route.line != null}
        />
        <div className="relative min-h-0 min-w-0 flex-1">
          {/* kanan atas peta: jejak hauler (Site Editor saja) + perluas peta */}
          <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
            {readOnly ? null : (
              <TrailButton
                hours={trailHours}
                fleetId={trailFleet}
                onHours={setTrailHours}
                onFleet={setTrailFleet}
                query={trail}
              />
            )}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-pressed={wide}
              aria-label={wide ? tr('Tampilkan panel') : tr('Perluas peta')}
              title={tr('Sembunyikan panel kiri dan kanan supaya peta lebih luas')}
              onClick={() => setWide(!wide)}
              className="shadow-sm"
            >
              {wide ? <Minimize2 /> : <Maximize2 />}
              {/* panel tersembunyi = peta sudah lebar, teks selalu muat */}
              <span className={cn(!wide && 'hidden min-[1500px]:inline')}>
                {wide ? tr('Tampilkan panel') : tr('Perluas peta')}
              </span>
            </Button>
          </div>
          {meta.data ? (
            <EditorMap
              meta={meta.data}
              geofences={gfq.data ?? null}
              selectedId={selectedId}
              draft={tab === 'geofence' ? draft : null}
              tool={mapTool}
              onSelect={(id) => tab === 'geofence' && select(id)}
              onBeginEdit={tab === 'geofence' && !readOnly ? beginShapeEdit : undefined}
              followRoadEnd={form.moveRoadEnd}
              roadDraft={tab === 'road' ? road.points : undefined}
              roadSmooth={road.smooth}
              onRoadPoint={road.addPoint}
              onRoadFinish={road.finish}
              staPoint={tab === 'sta' ? (sign.placing ? sign.point : sta.point) : null}
              onStaPoint={sign.placing ? sign.onMapClick : sta.onMapClick}
              onSignClick={
                tab === 'sta'
                  ? (id) => {
                      sta.select(null)
                      sign.select(id)
                    }
                  : undefined
              }
              highlight={highlight}
              onRoadClick={pickRoadOnMap}
              roadFirst={tab !== 'geofence'}
              showSta={showSta}
              showSigns={showSigns}
              showDesign={showDesign}
              dxfPreview={tab === 'sta' ? dxf.geojson : null}
              designPreview={tab === 'map' ? (overlay.preview.data?.data ?? null) : null}
              designMisplaced={tab === 'map' && overlayData?.outsideSite ? overlayData.bounds : null}
              basemapPreview={tab === 'map' ? basemapPreview : null}
              onDraftChange={setDraft}
              onDraftStep={stepShape}
              route={tab === 'route' ? route.line : null}
              routeNodes={
                tab === 'route' ? route.nodes : tab === 'road' && wp.selectedId ? [wp.selectedId] : []
              }
              onNodeClick={route.onNodeClick}
              nodesDraggable={tab === 'road' && !readOnly && mapTool === 'select'}
              onNodeMove={dropNode}
              onNodePick={(id) => {
                road.select(null)
                wp.select(id)
              }}
              onWaypointPoint={wp.onMapClick}
              reshapeRoad={reshapeTarget}
              onRoadReshape={reshapeRoad}
              focus={focus}
              trail={!readOnly && trailHours > 0 ? (trail.data?.geojson ?? null) : null}
              roads={roads.data ?? null}
              className="absolute inset-0"
            />
          ) : meta.isError ? (
            <div className="p-4">
              <ErrorState message={meta.error.message} />
            </div>
          ) : (
            <Skeleton className="absolute inset-0 rounded-none" />
          )}
          {tab === 'geofence' && !readOnly ? (
            <div className="absolute top-3 left-3 flex items-center gap-1 rounded-control border border-line bg-surface-1/95 p-1 shadow-sm">
              <ToolButton
                active={tool === 'select'}
                label={tr('Pilih')}
                onClick={() => mode.kind !== 'new' && setTool('select')}
              >
                <MousePointer2 />
              </ToolButton>
              <ToolButton
                active={tool === 'polygon'}
                label={tr('Gambar polygon')}
                onClick={() => startNew('polygon')}
              >
                <Hexagon />
              </ToolButton>
              <ToolButton
                active={tool === 'circle'}
                label={tr('Gambar lingkaran')}
                onClick={() => startNew('circle')}
              >
                <Circle />
              </ToolButton>
              <ToolButton
                active={tool === 'rect'}
                label={tr('Gambar persegi')}
                onClick={() => startNew('rect')}
              >
                <Square />
              </ToolButton>
              <ToolButton
                active={tool === 'pencil'}
                label={tr('Gambar bebas')}
                onClick={() => startNew('pencil')}
              >
                <Pencil />
              </ToolButton>
              <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />
              <ToolButton
                active={tool === 'dispo' && form.type === 'loading'}
                label={tr('Loading point dengan kotak antrian')}
                onClick={() => startNew('dispo', undefined, 'loading')}
              >
                <PackageIcon tone="text-gf-loading" />
              </ToolButton>
              <ToolButton
                active={tool === 'dispo' && form.type === 'dumping'}
                label={tr('Dumping point dengan kotak antrian')}
                onClick={() => startNew('dispo', undefined, 'dumping')}
              >
                <PackageIcon tone="text-gf-dumping" />
              </ToolButton>
              <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />
              <ToolButton
                active={false}
                disabled={shapeHist.past.length === 0}
                label={tr('Urungkan (Ctrl+Z)')}
                onClick={() => travelShape('undo')}
              >
                <Undo2 />
              </ToolButton>
              <ToolButton
                active={false}
                disabled={shapeHist.future.length === 0}
                label={tr('Ulangi (Ctrl+Shift+Z)')}
                onClick={() => travelShape('redo')}
              >
                <Redo2 />
              </ToolButton>
            </div>
          ) : null}
          {tab === 'road' && !readOnly ? (
            <>
              <RoadDrawBar editor={road} className="absolute top-3 left-3 max-w-[calc(100%-1.5rem)]" />
              <WaypointAddBar editor={wp} className="absolute top-3 left-3 max-w-[calc(100%-1.5rem)]" />
            </>
          ) : null}
          {readOnly ? null : (
            <MapHint
              tab={tab}
              tool={tool}
              draft={draft}
              routeHint={
                tab === 'road' || tab === 'map' ? null : tab === 'sta' ? (sign.hint ?? sta.hint) : route.hint
              }
            />
          )}
        </div>
      </div>

      {/* kanan */}
      <aside className={cn('min-h-0 border-l border-line bg-surface-1', wide && 'hidden')}>
        {tab === 'map' ? (
          <OverlayPanel editor={overlay} onView={viewBounds} />
        ) : tab === 'route' ? (
          <RoutePanel editor={route} readOnly={readOnly} />
        ) : tab === 'road' ? (
          wp.adding || wp.selected ? (
            <WaypointPanel editor={wp} readOnly={readOnly} />
          ) : (
            <RoadPanel editor={road} readOnly={readOnly} />
          )
        ) : tab === 'sta' ? (
          dxf.open && !readOnly ? (
            <DxfImportPanel editor={dxf} />
          ) : sign.placing || sign.selected ? (
            <SignPanel editor={sign} readOnly={readOnly} />
          ) : (
            <StaPanel editor={sta} readOnly={readOnly} />
          )
        ) : readOnly && selected ? (
          <GeofenceInfo
            props={selected.properties}
            materialName={materialList?.find((m) => m.code === selected.properties.materialCode)?.name}
            pairName={
              selected.properties.type === 'destination'
                ? nameOf(selected.properties.parentId)
                : (destinationOf(selected.properties.id)?.properties.name ?? null)
            }
          />
        ) : mode.kind === 'idle' || readOnly ? (
          <div className="p-4">
            <EmptyState
              title={tr('Pilih geofence')}
              description={
                readOnly
                  ? tr('Klik geofence di daftar atau di peta untuk melihat detailnya.')
                  : tr('Klik geofence di daftar atau di peta untuk mengubah, atau gambar yang baru.')
              }
            />
          </div>
        ) : mode.kind === 'new' && !draft?.closed ? (
          <div className="p-4">
            <EmptyState
              title={
                tool === 'dispo'
                  ? form.type === 'loading'
                    ? tr('Loading point satu grup')
                    : tr('Dumping point satu grup')
                  : tool === 'circle'
                    ? tr('Gambar lingkaran')
                    : tool === 'rect'
                      ? tr('Gambar persegi')
                      : tool === 'pencil'
                        ? tr('Gambar bebas')
                        : tr('Gambar polygon')
              }
              description={
                tool === 'dispo'
                  ? tr(
                      'Klik di road tempat truk berhenti. Lingkaran langsung jadi, kotak antrian kuning di road masuknya dibuat otomatis saat disimpan.',
                    )
                  : tool === 'circle'
                    ? tr('Klik titik pusat, lalu klik lagi untuk menentukan jari-jari.')
                    : tool === 'rect'
                      ? tr('Tekan di satu sudut, tarik ke sudut seberang, lalu lepas.')
                      : tool === 'pencil'
                        ? tr('Tekan lalu gores di peta. Lepas untuk menutup bentuknya.')
                        : tr(
                            'Klik di peta untuk menambah titik. Klik titik pertama atau tekan Enter untuk menutup. Esc untuk batal.',
                          )
              }
            />
          </div>
        ) : (
          <GeofenceForm
            isNew={mode.kind === 'new'}
            id={mode.kind === 'edit' ? mode.id : null}
            canDelete={
              mode.kind === 'edit' &&
              selected?.properties.source === 'editor' &&
              selected.properties.type !== 'destination'
            }
            parentName={mode.kind === 'new' ? nameOf(mode.parentId) : nameOf(selected?.properties.parentId)}
            destination={
              mode.kind === 'edit' &&
              selected &&
              selected.properties.type === form.type &&
              (form.type === 'loading' || form.type === 'dumping')
                ? { exists: destinationOf(selected.properties.id) !== null }
                : null
            }
            rebuilding={rebuild.isPending}
            urgentStatus={
              mode.kind === 'edit' && selected?.properties.urgent
                ? {
                    target: selected.properties.urgentTarget ?? null,
                    progress: selected.properties.urgentProgress ?? { rit: 0, volume: 0 },
                    closedByTarget: selected.properties.urgentClosedByTarget === true,
                  }
                : null
            }
            onRebuildDestination={() => {
              if (mode.kind !== 'edit') return
              const id = mode.id
              if (!destinationOf(id)) return rebuild.mutate(id)
              void confirm({
                title: tr('Buat ulang kotak antrian?'),
                message: tr(
                  'Bentuk kotak antrian {0} sekarang diganti hasil road masuk. Tindakan ini tidak bisa dibatalkan.',
                  nameOf(id) ?? id,
                ),
                confirmLabel: tr('Buat ulang'),
                onConfirm: () => rebuild.mutateAsync(id),
              })
            }}
            onDrawDestination={() => selected && startNew('polygon', selected.properties)}
            savedNode={
              mode.kind === 'edit' && selected?.properties.type === form.type
                ? {
                    nodeId: selected.properties.nodeId ?? null,
                    manual: selected.properties.nodeManual === true,
                  }
                : null
            }
            stopOptions={stopOptions}
            form={form}
            onChange={setForm}
            draft={draft}
            editingShape={editingShape}
            onEditShape={() => void beginShapeEdit()}
            onSave={() => save.mutate(false)}
            onCancel={() => (mode.kind === 'new' ? reset() : select(mode.kind === 'edit' ? mode.id : null))}
            onDelete={() => {
              if (mode.kind !== 'edit') return
              const id = mode.id
              void confirm({
                title: tr('Hapus geofence {0}?', nameOf(id) ?? id),
                message: tr(
                  'Geofence {0} hilang dari peta dan tidak dihitung lagi. Tindakan ini tidak bisa dibatalkan.',
                  id,
                ),
                confirmLabel: tr('Hapus geofence'),
                destructive: true,
                onConfirm: () => remove.mutateAsync(id),
              })
            }}
            saving={save.isPending}
            materials={materials}
          />
        )}
      </aside>
    </div>
  )
}

function ViewLink({
  href,
  active,
  children,
}: {
  href: '/site' | '/site/editor'
  active: boolean
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-control px-3 text-dense font-medium transition-colors [&_svg]:size-4',
        active ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:text-ink',
      )}
    >
      {children}
    </Link>
  )
}

/** Ikon satu grup: lingkaran area kerja (warna tipenya) + kotak antrian kuning kecil di pojok. */
function PackageIcon({ tone }: { tone: string }) {
  return (
    <span aria-hidden className="relative inline-flex size-4">
      <Circle className={cn('size-4', tone)} />
      <Square className="absolute -right-1 -bottom-1 size-2.5 fill-gf-destination text-gf-destination" />
    </span>
  )
}

function ToolButton({
  active,
  label,
  onClick,
  children,
  disabled = false,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: React.ReactNode
  disabled?: boolean
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(active && 'bg-surface-3 text-ink')}
    >
      {children}
    </Button>
  )
}

function MapHint({
  tab,
  tool,
  draft,
  routeHint,
}: {
  tab: Tab
  tool: Tool
  draft: Draft | null
  routeHint: string | null
}) {
  let text: string | null = null
  if (tab !== 'geofence') text = routeHint
  else if (tool === 'polygon')
    text =
      draft?.shape === 'polygon' && draft.ring.length >= 3
        ? tr('Klik titik pertama atau tekan Enter untuk menutup polygon')
        : tr('Klik di peta untuk menambah titik')
  else if (tool === 'dispo') text = tr('Klik di road tempat truk berhenti')
  else if (tool === 'circle')
    text =
      draft && !draft.closed ? tr('Klik lagi untuk menentukan jari-jari') : tr('Klik titik pusat lingkaran')
  else if (tool === 'rect')
    text =
      draft && !draft.closed ? tr('Lepas untuk menutup bentuk') : tr('Tekan lalu tarik dari sudut ke sudut')
  else if (tool === 'pencil')
    text = draft && !draft.closed ? tr('Lepas untuk menutup bentuk') : tr('Tekan lalu gores di peta')
  else if (tool === 'edit')
    text = tr('Geser titik untuk mengubah bentuk, seret sudut kotak untuk mengubah ukuran, lalu Simpan')
  if (!text) return null
  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-control border border-line bg-surface-1/95 px-3 py-1.5 text-dense text-ink shadow-sm">
      {text}
    </div>
  )
}

'use client'

import { type ActiveBasemap, isLoader } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { bbox } from '@turf/turf'
import type { Feature, Geometry, MultiPolygon, Point, Polygon } from 'geojson'
import {
  Circle,
  FileUp,
  Hexagon,
  Map as MapIcon,
  MousePointer2,
  Pencil,
  PencilRuler,
  Plus,
  Route as RouteIcon,
  Search,
  Signpost,
  Spline,
  Square,
} from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EmptyState, ErrorState, LoadingRows, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useMaterials } from '@/lib/materials'
import { type TrailHours, useGeofences, useRoads, useSiteMeta, useTrail, useUnitsMaster } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { BasemapPanel } from './basemap-panel'
import { type Draft, draftFromFeature, stopNodeOptions, toPolygon } from './draw'
import { DxfImportPanel, useDxfImport } from './dxf-import'
import { EditorMap, type Tool } from './editor-map'
import { GeofenceForm, type GfForm } from './geofence-form'
import { GeofenceInfo } from './geofence-info'
import { GF_TYPE_DOT, GF_TYPE_LABEL, GF_TYPES, type GfProps } from './labels'
import { ListGroup, useCollapsed } from './list-group'
import { MapLayers } from './map-layers'
import { notify } from './notify'
import { OverlayPanel, useOverlayImport } from './overlay-panel'
import { RoadDrawBar, RoadList, RoadPanel, useRoadEditor } from './road-panel'
import { RouteList, RoutePanel, useRouteEditor } from './route-panel'
import { SignList, SignPanel, useSignEditor } from './sign-panel'
import { StaList, StaPanel, useStaEditor } from './sta-panel'

type Tab = 'geofence' | 'road' | 'sta' | 'route' | 'map'
/** `parentId`: sedang menggambar kotak destination untuk area kerja itu */
type Mode =
  | { kind: 'idle' }
  | { kind: 'new'; parentId?: string }
  | { kind: 'edit'; id: string; shape: boolean }

const EMPTY_FORM: GfForm = {
  name: '',
  type: 'restricted',
  speedLimitKmh: '',
  materialCode: '',
  loaderUnitId: '',
  isActive: true,
  urgent: false,
  stopNode: '',
}

function formFrom(p: GfProps): GfForm {
  return {
    name: p.name,
    type: p.type,
    speedLimitKmh: p.speedLimitKmh == null ? '' : String(p.speedLimitKmh),
    materialCode: p.materialCode ?? '',
    loaderUnitId: p.loaderUnitId ?? '',
    isActive: p.isActive,
    urgent: p.urgent === true,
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

export function EditorView({
  readOnly = false,
  canEdit = false,
}: {
  readOnly?: boolean
  canEdit?: boolean
} = {}) {
  const qc = useQueryClient()
  const meta = useSiteMeta()
  const gfq = useGeofences()
  const roads = useRoads()
  const units = useUnitsMaster()
  const [tab, setTab] = useState<Tab>('geofence')
  const [tool, setTool] = useState<Tool>('select')
  const [mode, setMode] = useState<Mode>({ kind: 'idle' })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [form, setForm] = useState<GfForm>(EMPTY_FORM)
  // versi geofence saat form dibuka: dikirim saat simpan, server menolak 409 kalau admin lain sudah mengubahnya
  const [version, setVersion] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<{ bbox: [number, number, number, number]; key: string } | null>(null)
  const route = useRouteEditor()
  const road = useRoadEditor(roads)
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
  const gfGroups = useCollapsed('geofence', selected?.properties.type)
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
  const loaders = useMemo(
    () => (units.data ?? []).filter((u) => isLoader(u.cls)).map((u) => u.id),
    [units.data],
  )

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

  const startNew = (shape: 'polygon' | 'circle' | 'rect' | 'pencil', parent?: GfProps) => {
    setSelectedId(null)
    setDraft(null)
    // pensil dipakai untuk infra: tipenya langsung Fasilitas, masih bisa diganti di form
    setForm(
      parent
        ? { ...EMPTY_FORM, name: tr('Destination {0}', parent.name), type: 'destination' }
        : shape === 'pencil'
          ? { ...EMPTY_FORM, type: 'facility' }
          : EMPTY_FORM,
    )
    setMode(parent ? { kind: 'new', parentId: parent.id } : { kind: 'new' })
    setTool(shape)
  }
  const nameOf = (id: string | null | undefined) =>
    features.find((f) => f.properties.id === id)?.properties.name ?? null
  const destinationOf = (id: string | null | undefined) =>
    features.find((f) => f.properties.type === 'destination' && f.properties.parentId === id) ?? null

  // bentuk baru selesai digambar: pindah ke alat edit supaya titik bisa langsung dirapikan
  useEffect(() => {
    if (draft?.closed && (tool === 'polygon' || tool === 'circle' || tool === 'rect' || tool === 'pencil'))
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
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, mode, draft, reset, select, readOnly])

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
      // kotak destination: cuma nama, status, dan bentuk (tipe dan area kerja terkunci di server)
      const body: Record<string, unknown> =
        form.type === 'destination'
          ? { name: form.name.trim(), isActive: form.isActive }
          : {
              name: form.name.trim(),
              type: form.type,
              speedLimitKmh: form.speedLimitKmh ? Number(form.speedLimitKmh) : null,
              materialCode:
                form.type === 'loading' || form.type === 'dumping' ? form.materialCode || null : null,
              loaderUnitId: form.type === 'loading' ? form.loaderUnitId || null : null,
              isActive: form.isActive,
              urgent: form.type === 'dumping' ? form.urgent : false,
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
      notify.success(tr('{0} disimpan, langsung dipakai worker', r.id))
      // area kerja baru tanpa jalan yang memotong: kotak destination harus digambar manual
      if (r.destinationId === null)
        notify.warning(tr('Belum ada road yang memotong area ini. Gambar kotak destination manual.'))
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
      notify.success(tr('Way point dipindah'))
      await qc.invalidateQueries({ queryKey: ['roads'] })
    },
    onError: (e, v) => {
      // rute fleet aktif ikut dihitung ulang: minta konfirmasi, lalu kirim ulang
      if (e instanceof ApiError && e.code === 'NODE_ROUTE_CONFIRM') {
        void confirm({
          title: tr('Hitung ulang rute fleet?'),
          message: e.message,
          confirmLabel: tr('Pindah dan kirim perintah'),
          onConfirm: () => moveNode.mutateAsync({ ...v, confirmRoute: true }),
        })
        return
      }
      notify.error(errMsg(e, tr('Gagal memindah way point')))
    },
  })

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
    onError: (e) => notify.error(errMsg(e, tr('Gagal membuat ulang kotak destination'))),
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

  const switchTab = (t: Tab) => {
    setTab(t)
    reset()
    setSelectedId(null)
    setTool(t === 'route' ? 'route' : 'select')
    road.select(null)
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
      if (e.key === 'Escape') {
        if (tab === 'road' && road.drawing) road.cancel()
        if (tab === 'sta' && sta.placing) sta.cancel()
        if (tab === 'sta' && sign.placing) sign.cancel()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, readOnly, road, sta, sign])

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
  const highlight = useMemo((): Feature | Geometry | null => {
    if (tab === 'geofence') return selected
    if (tab === 'road') return roadSel
    if (tab === 'route') return routeSel?.geometry ?? null
    if (signSelId) return roads.data?.signs.features.find((f) => f.properties?.id === signSelId) ?? null
    return staSel ? { type: 'Point', coordinates: [staSel.lon, staSel.lat] } : null
  }, [tab, selected, roadSel, routeSel, signSelId, staSel, roads.data])

  const editingShape = mode.kind === 'edit' && mode.shape

  return (
    <div className="absolute inset-0 grid grid-cols-[300px_minmax(0,1fr)_340px] grid-rows-[auto_minmax(0,1fr)] bg-bg">
      {/* bar atas */}
      <div className="col-span-3 flex flex-wrap items-end gap-x-4 border-b border-line px-4 pt-3">
        <div className="pb-3">
          <h1 className="text-title font-semibold text-ink">
            {readOnly ? tr('Site Monitoring') : tr('Site Editor')}
          </h1>
          <p className="text-dense text-ink-2">
            {readOnly
              ? tr('Peta site, geofence, dan rute. Mode lihat.')
              : tr('Perubahan langsung dipakai worker untuk ritase, overspeed, dan zona.')}
          </p>
        </div>
        {readOnly && canEdit ? (
          <Button asChild size="sm" variant="secondary" className="mb-3 self-center">
            <Link href="/site/editor">
              <PencilRuler />
              {tr('Buka Site Editor')}
            </Link>
          </Button>
        ) : null}
      </div>

      {/* kiri: tab di atas kolom yang isinya diaturnya (daftar kiri + panel kanan) */}
      <aside className="flex min-h-0 flex-col border-r border-line bg-surface-1">
        <Tabs
          value={tab}
          onValueChange={(v) => switchTab(v as Tab)}
          activationMode="manual"
          className="border-b border-line-subtle p-2"
        >
          <TabsList
            aria-label={tr('Jenis editor')}
            className={cn(
              'grid h-auto w-full justify-stretch gap-0.5',
              readOnly ? 'grid-cols-[repeat(4,auto)]' : 'grid-cols-[repeat(5,auto)]',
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
                className="h-auto min-w-0 flex-col gap-0.5 px-1 py-1.5 text-label data-[state=active]:bg-surface-3"
              >
                <Icon aria-hidden />
                <span className="max-w-full truncate">{label}</span>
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
                  placeholder={tr('Cari nama atau ID')}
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
              ) : gfq.isError ? (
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
          <RoadList editor={road} readOnly={readOnly} />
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

      {/* peta: lapisan & legenda menempel di kiri peta (tidak menutupi peta), peta menyesuaikan lebar sendiri */}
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
          trail={
            readOnly
              ? undefined
              : {
                  hours: trailHours,
                  fleetId: trailFleet,
                  onHours: setTrailHours,
                  onFleet: setTrailFleet,
                  query: trail,
                }
          }
        />
        <div className="relative min-h-0 min-w-0 flex-1">
          {meta.data ? (
            <EditorMap
              meta={meta.data}
              geofences={gfq.data ?? null}
              selectedId={selectedId}
              draft={tab === 'geofence' ? draft : null}
              tool={mapTool}
              onSelect={(id) => tab === 'geofence' && select(id)}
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
              route={tab === 'route' ? route.line : null}
              routeNodes={tab === 'route' ? route.nodes : []}
              onNodeClick={route.onNodeClick}
              nodesDraggable={tab === 'road' && !readOnly && tool === 'select'}
              onNodeMove={(id, lonlat) => moveNode.mutate({ id, lonlat })}
              focus={focus}
              trail={trailHours > 0 ? (trail.data?.geojson ?? null) : null}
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
            </div>
          ) : null}
          {tab === 'road' && !readOnly ? (
            <RoadDrawBar editor={road} className="absolute top-3 left-3 max-w-[calc(100%-1.5rem)]" />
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
      <aside className="min-h-0 border-l border-line bg-surface-1">
        {tab === 'map' ? (
          <OverlayPanel editor={overlay} onView={viewBounds} />
        ) : tab === 'route' ? (
          <RoutePanel editor={route} readOnly={readOnly} />
        ) : tab === 'road' ? (
          <RoadPanel editor={road} readOnly={readOnly} />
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
                tool === 'circle'
                  ? tr('Gambar lingkaran')
                  : tool === 'rect'
                    ? tr('Gambar persegi')
                    : tool === 'pencil'
                      ? tr('Gambar bebas')
                      : tr('Gambar polygon')
              }
              description={
                tool === 'circle'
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
            onRebuildDestination={() => {
              if (mode.kind !== 'edit') return
              const id = mode.id
              if (!destinationOf(id)) return rebuild.mutate(id)
              void confirm({
                title: tr('Buat ulang kotak destination?'),
                message: tr(
                  'Bentuk kotak destination {0} sekarang diganti hasil road masuk. Tindakan ini tidak bisa dibatalkan.',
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
            onEditShape={() => {
              if (!selected || mode.kind !== 'edit') return
              setDraft(draftFromFeature(selected.geometry as never, selected.properties.shape))
              setMode({ ...mode, shape: true })
              setTool('edit')
            }}
            onSave={() => save.mutate(false)}
            onCancel={() => (mode.kind === 'new' ? reset() : select(mode.kind === 'edit' ? mode.id : null))}
            onDelete={() => {
              if (mode.kind !== 'edit') return
              const id = mode.id
              void confirm({
                title: tr('Hapus geofence {0}?', nameOf(id) ?? id),
                message: tr(
                  'Geofence {0} hilang dari peta dan tidak dipakai worker lagi. Tindakan ini tidak bisa dibatalkan.',
                  id,
                ),
                confirmLabel: tr('Hapus geofence'),
                destructive: true,
                onConfirm: () => remove.mutateAsync(id),
              })
            }}
            saving={save.isPending}
            materials={materials}
            loaders={loaders}
          />
        )}
      </aside>
    </div>
  )
}

function ToolButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: React.ReactNode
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

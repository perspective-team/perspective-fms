'use client'

import {
  type FleetDraft,
  type FleetDraftContext,
  type FleetIssue,
  type FleetIssueField,
  fmtNumber,
  truckFit,
  UNAVAILABLE_STATUSES,
  unitLabel,
  validateFleetDraft,
} from '@fms/domain'
import type { MaterialUnit } from '@fms/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info, MapPin, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/live/status-badge'
import { Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import {
  type FleetCard,
  type FleetPreview,
  type FleetSaveResult,
  type FleetSetting,
  fleetIssueText,
} from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { useUnitsField } from '@/lib/live/store'
import { STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { FleetRouteMap } from './fleet-route-map'
import { matchesText } from './fleet-search'
import { MF_BAND_LABEL, MF_BAND_TEXT } from './fleet-setting'
import { SearchBox } from './search-box'

const EMPTY_DRAFT: FleetDraft = {
  name: '',
  loaderUnitId: null,
  materialCode: null,
  dumpGeofenceId: null,
  truckIds: [],
  isActive: true,
}

const draftOf = (f: FleetCard): FleetDraft => ({
  name: f.name,
  loaderUnitId: f.loaderUnitId,
  materialCode: f.materialCode,
  dumpGeofenceId: f.dumpGeofenceId,
  truckIds: [...f.truckIds],
  isActive: f.isActive,
})

const sectionCls = 'flex flex-col gap-2'
const legendCls = 'text-label font-semibold uppercase tracking-wide text-ink-3'

/** Editor fleet di panel samping kanan: isian, pratinjau rute, angka perencanaan, simpan/hapus. */
export function FleetEditor({
  fleetId,
  data,
  onClose,
}: {
  fleetId: string | null
  data: FleetSetting
  onClose: () => void
}) {
  const qc = useQueryClient()
  const card = fleetId && fleetId !== 'new' ? (data.fleets.find((f) => f.id === fleetId) ?? null) : null
  const isNew = fleetId === 'new'
  const [draft, setDraft] = useState<FleetDraft>(EMPTY_DRAFT)
  const [materialTouched, setMaterialTouched] = useState(false)
  const [confirmRoute, setConfirmRoute] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [truckQ, setTruckQ] = useState('')
  const stOf = useUnitsField('st')

  // biome-ignore lint/correctness/useExhaustiveDependencies: isi ulang cuma saat fleet yang dibuka berganti
  useEffect(() => {
    if (!fleetId) return
    setDraft(card ? draftOf(card) : EMPTY_DRAFT)
    setMaterialTouched(!!card)
    setTruckQ('')
  }, [fleetId])

  const set = <K extends keyof FleetDraft>(k: K, v: FleetDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  const ctx: FleetDraftContext = useMemo(
    () => ({
      editingId: card?.id ?? null,
      fleets: data.fleets.map((f) => ({
        id: f.id,
        name: f.name,
        isActive: f.isActive,
        loaderUnitId: f.loaderUnitId,
        loadGeofenceId: f.loadGeofenceId,
      })),
      loaders: data.loaders.map((l) => ({
        unitId: l.unitId,
        passes: l.passes,
        loadArea: l.loadArea
          ? { id: l.loadArea.id, nodeId: l.loadArea.nodeId, isActive: l.loadArea.isActive }
          : null,
      })),
      dumps: data.dumps,
      materials: data.materials.map((m) => ({ code: m.code, isActive: m.isActive })),
      trucks: data.trucks.map((t) => ({ ...t, status: stOf[t.unitId] ?? t.status })),
    }),
    [data, card?.id, stOf],
  )
  const issues = useMemo(() => validateFleetDraft(draft, ctx), [draft, ctx])
  const issueOf = (field: FleetIssueField): FleetIssue | undefined => issues.find((i) => i.field === field)
  const text = (i: FleetIssue | undefined) => (i ? fleetIssueText(i, { loader: draft.loaderUnitId }) : null)

  const loader = data.loaders.find((l) => l.unitId === draft.loaderUnitId) ?? null
  const material = data.materials.find((m) => m.code === draft.materialCode) ?? null
  const unit = material ? unitLabel(material.unit as MaterialUnit) : ''

  // pratinjau cuma kalau alat muat, material, dan titik buang lolos; debounce 300 ms
  const previewReady =
    !issueOf('loader') && !issueOf('material') && !issueOf('dump') && !!draft.dumpGeofenceId
  const previewBody = previewReady
    ? {
        loaderUnitId: draft.loaderUnitId,
        materialCode: draft.materialCode,
        dumpGeofenceId: draft.dumpGeofenceId,
        truckIds: draft.truckIds,
        ...(card ? { fleetId: card.id } : {}),
      }
    : null
  const [debounced, setDebounced] = useState<typeof previewBody>(null)
  const previewKey = JSON.stringify(previewBody)
  // biome-ignore lint/correctness/useExhaustiveDependencies: kunci JSON mewakili isi body
  useEffect(() => {
    const t = setTimeout(() => setDebounced(previewBody), 300)
    return () => clearTimeout(t)
  }, [previewKey])
  const preview = useQuery({
    queryKey: ['fleet-preview', debounced],
    queryFn: () => api<FleetPreview>('/api/fleets/preview', { method: 'POST', json: debounced }),
    enabled: !!fleetId && !!debounced,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const routeError =
    preview.error instanceof ApiError && preview.error.status === 422 ? preview.error.message : null

  const routeChanged =
    !!card &&
    (draft.loaderUnitId !== card.loaderUnitId ||
      (loader?.loadArea?.id ?? null) !== card.loadGeofenceId ||
      draft.dumpGeofenceId !== card.dumpGeofenceId)
  const needsConfirm = routeChanged && card?.isActive && card.truckIds.length > 0
  const areaMaterialChanges =
    !!loader?.loadArea && !!draft.materialCode && loader.loadArea.materialCode !== draft.materialCode

  const save = useMutation({
    mutationFn: (confirm: boolean) => {
      if (!card) return api<FleetSaveResult>('/api/fleets', { method: 'POST', json: draft })
      const patch: Record<string, unknown> = { confirmRouteChange: confirm }
      const base = draftOf(card)
      for (const k of Object.keys(draft) as (keyof FleetDraft)[])
        if (JSON.stringify(draft[k]) !== JSON.stringify(base[k])) patch[k] = draft[k]
      return api<FleetSaveResult>(`/api/fleets/${card.id}`, { method: 'PATCH', json: patch })
    },
    onSuccess: (r) => {
      toast.success(tr('Fleet disimpan, langsung dipakai'))
      for (const s of r.skipped) toast.warning(tr('{0} belum dipindah: {1}', s.unitId, s.reason))
      setConfirmRoute(false)
      for (const k of ['fleet-setting', 'dispatch', 'fleets']) void qc.invalidateQueries({ queryKey: [k] })
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'FLEET_ROUTE_CONFIRM') {
        setConfirmRoute(true)
        return
      }
      toast.error(e instanceof ApiError ? e.message : tr('Fleet belum tersimpan. Coba lagi.'))
    },
  })
  const remove = useMutation({
    mutationFn: () => api(`/api/fleets/${card?.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(tr('Fleet dihapus'))
      setConfirmDelete(false)
      for (const k of ['fleet-setting', 'dispatch', 'fleets']) void qc.invalidateQueries({ queryKey: [k] })
      onClose()
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Fleet belum terhapus. Coba lagi.')),
  })

  const blockingCount = issues.length + (routeError ? 1 : 0)
  const canSave =
    blockingCount === 0 && !!preview.data && !preview.isFetching && !preview.isError && !save.isPending
  const lockActive = !!card && card.truckIds.length > 0

  const loaderReason = (l: FleetSetting['loaders'][number]): string | null => {
    if (!l.loadArea?.isActive)
      return fleetIssueText({ field: 'loader', code: 'loader_no_load_area' }, { loader: l.unitId })
    if (!l.loadArea.nodeId)
      return fleetIssueText({ field: 'loader', code: 'load_area_no_node' }, { loader: l.unitId })
    const busy = data.fleets.find(
      (f) =>
        f.isActive &&
        f.id !== card?.id &&
        (f.loaderUnitId === l.unitId || (l.loadArea && f.loadGeofenceId === l.loadArea.id)),
    )
    if (busy && draft.isActive)
      return fleetIssueText({ field: 'loader', code: 'loader_in_use', ref: busy.name }, { loader: l.unitId })
    return null
  }

  const dumps = data.dumps.filter(
    (d) =>
      (d.isActive || d.id === draft.dumpGeofenceId) &&
      (!d.materialCode || !draft.materialCode || d.materialCode === draft.materialCode),
  )

  const truckRows = data.trucks.map((t) => {
    const st = stOf[t.unitId] ?? t.status
    const fit = loader && draft.materialCode ? truckFit(t, loader.passes, draft.materialCode) : 'ok'
    const unavailable = t.fleetId !== card?.id && st !== null && UNAVAILABLE_STATUSES.includes(st)
    const reason =
      fit === 'model_incompatible'
        ? tr('Model tidak bisa dimuat {0}', draft.loaderUnitId ?? '')
        : fit === 'no_payload'
          ? tr('Payload material ini belum diisi')
          : unavailable && st
            ? STATUS_LABEL[st]
            : null
    return { t, st, reason }
  })
  const okTrucks = truckRows.filter((r) => !r.reason || draft.truckIds.includes(r.t.unitId))
  const badTrucks = truckRows.filter((r) => r.reason && !draft.truckIds.includes(r.t.unitId))
  // cuma menyaring tampilan; draft.truckIds (yang disimpan) tidak ikut berubah
  const truckMatches = ({ t, st, reason }: (typeof truckRows)[number]) =>
    matchesText(truckQ, [t.unitId, t.modelId, t.fleetName, st ? STATUS_LABEL[st] : null, reason])
  const toggleTruck = (id: string, on: boolean) =>
    set('truckIds', on ? [...draft.truckIds, id] : draft.truckIds.filter((x) => x !== id))

  const p = preview.data

  return (
    <Dialog open={!!fleetId} onOpenChange={(o) => !o && onClose()}>
      {/* modal besar di tengah: form di kiri, peta rute + angka di kanan (lg), satu kolom di layar sempit */}
      <DialogContent className="flex h-[min(900px,92vh)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1240px,calc(100%-4rem))]">
        <DialogHeader className="border-b border-line-subtle px-5 py-4">
          <DialogTitle className="text-section">{isNew ? tr('Fleet baru') : (card?.name ?? '')}</DialogTitle>
          <DialogDescription>
            {isNew ? tr('Kode fleet dibuat otomatis saat disimpan.') : tr('Kode {0}', card?.id ?? '')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-4 lg:grid lg:grid-cols-2 lg:gap-8 lg:overflow-hidden">
          <div className="flex flex-col gap-6 lg:min-h-0 lg:overflow-y-auto lg:-ml-1 lg:pr-1 lg:pl-1">
            {/* nama + aktif */}
            <div className="flex flex-wrap items-start gap-4">
              <label
                className="flex min-w-[240px] flex-1 flex-col gap-1.5 text-label text-ink-2"
                htmlFor="fleet-name"
              >
                <LabelText required>{tr('Nama fleet')}</LabelText>
                <Input
                  id="fleet-name"
                  aria-required
                  value={draft.name}
                  maxLength={60}
                  onChange={(e) => set('name', e.target.value)}
                  aria-invalid={!!issueOf('name')}
                  aria-describedby={issueOf('name') ? 'fleet-name-err' : undefined}
                />
                {issueOf('name') ? (
                  <FieldError id="fleet-name-err">{text(issueOf('name'))}</FieldError>
                ) : null}
              </label>
              <div className="flex flex-col gap-1.5 pt-0.5">
                <span className="flex items-center gap-2 text-ui text-ink">
                  <Switch
                    checked={draft.isActive}
                    onCheckedChange={(v) => set('isActive', v)}
                    disabled={lockActive}
                    aria-label={tr('Aktif')}
                  />
                  {tr('Aktif')}
                </span>
                {lockActive ? (
                  <span className="text-label text-ink-3">{tr('Pindahkan semua truk dulu')}</span>
                ) : null}
              </div>
            </div>

            {/* alat muat */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>
                <LabelText required={!card}>{tr('Front loading')}</LabelText>
              </legend>
              {/* fleet lama terkunci ke alat muatnya; ganti alat muat = bikin fleet baru */}
              {card ? (
                <div className="flex flex-col rounded-control border border-line bg-surface-2 p-2.5">
                  <span className="text-ui font-semibold text-ink">
                    {card.loaderUnitId} <span className="font-normal text-ink-2">{card.loaderModel}</span>
                  </span>
                  <span className="truncate text-label text-ink-2">
                    {loader?.loadArea?.name ?? tr('Tanpa area front')}
                  </span>
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-label={tr('Front loading')}
                  aria-required
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {data.loaders.map((l) => {
                    const reason = loaderReason(l)
                    const selected = draft.loaderUnitId === l.unitId
                    return (
                      <label
                        key={l.unitId}
                        className={cn(
                          'flex cursor-pointer items-start gap-2 rounded-control border p-2.5',
                          selected ? 'border-accent-line bg-surface-3' : 'border-line bg-surface-2',
                          reason && !selected && 'cursor-not-allowed opacity-60',
                        )}
                      >
                        <input
                          type="radio"
                          name="fleet-loader"
                          value={l.unitId}
                          checked={selected}
                          disabled={!!reason && !selected}
                          aria-label={l.unitId}
                          onChange={() => {
                            setDraft((d) => ({
                              ...d,
                              loaderUnitId: l.unitId,
                              materialCode: materialTouched
                                ? d.materialCode
                                : (l.loadArea?.materialCode ??
                                  data.materials.find((m) => m.isActive)?.code ??
                                  null),
                            }))
                          }}
                          className="mt-1 accent-accent"
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="text-ui font-semibold text-ink">
                            {l.unitId} <span className="font-normal text-ink-2">{l.modelId}</span>
                          </span>
                          <span className="truncate text-label text-ink-2">
                            {l.loadArea?.name ?? tr('Tanpa area front')}
                          </span>
                          {reason ? <span className="text-label text-ink-3">{reason}</span> : null}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
              {loader?.loadArea ? (
                <p className="flex items-center gap-1.5 text-label text-ink-2">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  {tr('Titik muat ikut posisi {0}: {1}', loader.unitId, loader.loadArea.name)}
                </p>
              ) : null}
              {issueOf('loader') ? <FieldError>{text(issueOf('loader'))}</FieldError> : null}
            </fieldset>

            {/* material */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>
                <LabelText required>Material</LabelText>
              </legend>
              <select
                aria-label="Material"
                aria-required
                className="h-9 max-w-xs rounded-control border border-line bg-surface-2 px-2 text-ui text-ink focus-visible:outline-2 focus-visible:outline-accent-line"
                value={draft.materialCode ?? ''}
                onChange={(e) => {
                  setMaterialTouched(true)
                  set('materialCode', e.target.value || null)
                }}
                aria-invalid={!!issueOf('material')}
              >
                <option value="">{tr('Pilih material')}</option>
                {data.materials
                  .filter((m) => m.isActive || m.code === draft.materialCode)
                  .map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.name}
                    </option>
                  ))}
              </select>
              {areaMaterialChanges && loader?.loadArea && material ? (
                <p className="flex items-center gap-1.5 text-label text-ink-2">
                  <Info className="size-3.5 shrink-0" aria-hidden />
                  {tr(
                    'Material area front {0} ikut diganti jadi {1} saat disimpan.',
                    loader.loadArea.name,
                    material.name,
                  )}
                </p>
              ) : null}
              {issueOf('material') ? <FieldError>{text(issueOf('material'))}</FieldError> : null}
            </fieldset>

            {/* titik buang */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>
                <LabelText required>{tr('Dumping point')}</LabelText>
              </legend>
              <div
                role="radiogroup"
                aria-label={tr('Dumping point')}
                aria-required
                className="grid gap-2 sm:grid-cols-2"
              >
                {dumps.map((d) => {
                  const selected = draft.dumpGeofenceId === d.id
                  const disabled = !d.nodeId && !selected
                  return (
                    <label
                      key={d.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded-control border p-2.5',
                        selected ? 'border-accent-line bg-surface-3' : 'border-line bg-surface-2',
                        disabled && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <input
                        type="radio"
                        name="fleet-dump"
                        value={d.id}
                        checked={selected}
                        disabled={disabled}
                        aria-label={d.name}
                        onChange={() => set('dumpGeofenceId', d.id)}
                        className="mt-1 accent-accent"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-ui text-ink">{d.name}</span>
                        {!d.nodeId ? (
                          <span className="flex items-center gap-1 text-label text-sev-serious">
                            <AlertTriangle className="size-3 shrink-0" aria-hidden />
                            {tr('Belum terhubung ke jalan')}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  )
                })}
              </div>
              {issueOf('dump') ? <FieldError>{text(issueOf('dump'))}</FieldError> : null}
              {routeError ? <FieldError>{routeError}</FieldError> : null}
            </fieldset>

            {/* truk */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>{tr('Hauler')}</legend>
              {!loader || !draft.materialCode ? (
                <p className="text-label text-ink-3">{tr('Pilih alat muat dan material dulu.')}</p>
              ) : (
                <>
                  <SearchBox
                    value={truckQ}
                    onChange={setTruckQ}
                    label={tr('Cari kode, model, fleet, atau status truk')}
                  />
                  {/* kiri: truk yang bisa ditambah, kanan: truk di fleet ini; klik baris untuk memindah */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      {
                        title: tr('Hauler tersedia'),
                        all: okTrucks.filter((r) => !draft.truckIds.includes(r.t.unitId)),
                        on: true,
                        empty: tr('Tidak ada truk yang cocok untuk {0}.', loader.unitId),
                      },
                      {
                        title: tr('Di fleet ini'),
                        all: okTrucks.filter((r) => draft.truckIds.includes(r.t.unitId)),
                        on: false,
                        empty: tr('Klik truk di kiri untuk menambah.'),
                      },
                    ]
                      .map((col) => ({ ...col, rows: col.all.filter(truckMatches) }))
                      .map((col) => (
                        <div key={col.title} className="flex min-w-0 flex-col gap-1.5">
                          <span className="text-label text-ink-2">
                            {truckQ.trim()
                              ? tr('{0} ({1} dari {2})', col.title, col.rows.length, col.all.length)
                              : `${col.title} (${col.all.length})`}
                          </span>
                          <ul className="flex max-h-72 flex-col divide-y divide-line-subtle overflow-y-auto rounded-control border border-line">
                            {col.rows.map(({ t, st, reason }) => {
                              const moving = !col.on && t.fleetId && t.fleetId !== card?.id
                              return (
                                <li key={t.unitId}>
                                  <button
                                    type="button"
                                    onClick={() => toggleTruck(t.unitId, col.on)}
                                    aria-label={
                                      col.on ? tr('Tambah {0}', t.unitId) : tr('Keluarkan {0}', t.unitId)
                                    }
                                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent-line"
                                  >
                                    <span className="flex min-w-0 flex-1 flex-col">
                                      <span className="flex items-baseline gap-2">
                                        <span className="text-ui font-semibold text-ink">{t.unitId}</span>
                                        <span className="text-label text-ink-2">{t.modelId}</span>
                                      </span>
                                      <span className="truncate text-label text-ink-2">
                                        {moving
                                          ? tr('pindah dari {0}', t.fleetName ?? '')
                                          : (t.fleetName ?? tr('Tanpa fleet'))}
                                      </span>
                                      {reason ? (
                                        <span className="text-label text-sev-serious">{reason}</span>
                                      ) : null}
                                    </span>
                                    {st ? <StatusBadge status={st} /> : null}
                                    {col.on ? (
                                      <Plus className="size-4 shrink-0 text-ink-2" aria-hidden />
                                    ) : (
                                      <X className="size-4 shrink-0 text-ink-2" aria-hidden />
                                    )}
                                  </button>
                                </li>
                              )
                            })}
                            {col.rows.length === 0 ? (
                              <li className="px-3 py-2 text-label text-ink-3">
                                {col.all.length ? tr('Tidak ada yang cocok') : col.empty}
                              </li>
                            ) : null}
                          </ul>
                        </div>
                      ))}
                  </div>
                  {badTrucks.length > 0 ? (
                    <details className="text-label text-ink-2">
                      <summary className="cursor-pointer text-ink-2">
                        {tr('Tidak cocok ({0})', badTrucks.length)}
                      </summary>
                      <ul className="mt-1 flex flex-col gap-0.5 pl-4">
                        {badTrucks.map(({ t, reason }) => (
                          <li key={t.unitId}>
                            <span className="text-ink">{t.unitId}</span> {t.modelId}: {reason}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {p?.mixedModels ? (
                    <p className="flex items-center gap-1.5 text-label text-ink-2">
                      <Info className="size-3.5 shrink-0" aria-hidden />
                      {tr('Angka perencanaan memakai {0} untuk semua truk.', p.truckModel)}
                    </p>
                  ) : null}
                </>
              )}
              {issueOf('trucks') ? <FieldError>{text(issueOf('trucks'))}</FieldError> : null}
            </fieldset>
          </div>

          {/* kolom kanan: peta rute besar + angka perencanaan */}
          <div className="flex flex-col gap-6 lg:min-h-0 lg:overflow-y-auto lg:px-1">
            {/* rute */}
            <section className={sectionCls} aria-label={tr('Rute')}>
              <h3 className={legendCls}>{tr('Rute')}</h3>
              {!previewReady ? (
                <p className="text-label text-ink-3">
                  {tr('Pilih alat muat, material, dan titik buang untuk melihat rute.')}
                </p>
              ) : (
                <>
                  <FleetRouteMap
                    haul={p?.haul.geometry.coordinates ?? null}
                    ret={p?.ret.geometry.coordinates ?? null}
                    className="h-64 w-full overflow-hidden rounded-control border border-line lg:h-[min(440px,44vh)]"
                  />
                  {p ? (
                    <p className="tabular flex flex-wrap gap-x-4 gap-y-1 text-dense text-ink">
                      <span>{tr('Jarak angkut {0}', `${fmtNumber(p.base.haulKm, 2)} km`)}</span>
                      <span className="text-ink-2">
                        {tr('Angkut {0} mnt', fmtNumber(p.base.haulLoadedMin, 1))}
                      </span>
                      <span className="text-ink-2">
                        {tr('Kembali {0} mnt', fmtNumber(p.base.returnEmptyMin, 1))}
                      </span>
                    </p>
                  ) : preview.isFetching ? (
                    <Skeleton className="h-5 w-64" />
                  ) : null}
                </>
              )}
            </section>

            {/* angka perencanaan */}
            <section className={sectionCls} aria-label={tr('Angka perencanaan')}>
              <h3 className={legendCls}>{tr('Angka perencanaan')}</h3>
              {p ? (
                <>
                  <dl className="tabular grid grid-cols-2 gap-x-4 gap-y-2 text-dense sm:grid-cols-4">
                    <Fig label={tr('Waktu muat')} value={tr('{0} mnt', fmtNumber(p.base.loadMin, 1))} />
                    <Fig
                      label={tr('Cycle time tanpa antri')}
                      value={tr('{0} mnt', fmtNumber(p.base.cycleMinNoQueue, 1))}
                    />
                    <Fig
                      label="MF"
                      value={fmtNumber(p.plan.mf, 2)}
                      hint={MF_BAND_LABEL(p.plan.mf)}
                      valueCls={MF_BAND_TEXT(p.plan.mf)}
                    />
                    <Fig
                      label={tr('Produktivitas')}
                      value={`${fmtNumber(p.plan.productivityPerHour)} ${unit}/${tr('jam')}`}
                    />
                    <Fig
                      label={tr('Perkiraan per shift')}
                      value={`${fmtNumber(Math.round(p.plan.perShiftEst / 10) * 10)} ${unit}`}
                    />
                    <Fig
                      label={tr('Ritase per truk per shift')}
                      value={fmtNumber(p.plan.ritasePerTruckPerShift, 1)}
                    />
                    <Fig
                      label={tr('Fuel ratio perkiraan')}
                      value={
                        p.plan.fuelRatioEst === null ? '-' : `${fmtNumber(p.plan.fuelRatioEst, 2)} L/${unit}`
                      }
                    />
                    <Fig label={tr('Model truk')} value={p.truckModel} />
                  </dl>
                  <p className="text-label text-ink-3">
                    {tr(
                      'Rumus sama dengan kalibrasi fleet bawaan: kecepatan rencana tiap ruas jalan, efisiensi kerja 0,83, dan 9,5 jam efektif per shift.',
                    )}
                  </p>
                </>
              ) : preview.isFetching ? (
                <Skeleton className="h-16 w-full" />
              ) : preview.isError && !routeError ? (
                <FieldError>{(preview.error as Error).message}</FieldError>
              ) : (
                <p className="text-label text-ink-3">{tr('Muncul setelah rute terhitung.')}</p>
              )}
            </section>
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line-subtle bg-surface-1 px-5 py-3">
          <Button
            onClick={() => (needsConfirm ? setConfirmRoute(true) : save.mutate(false))}
            disabled={!canSave}
          >
            {save.isPending ? tr('Menyimpan') : tr('Simpan')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {tr('Batal')}
          </Button>
          {blockingCount > 0 ? (
            <span className="text-label text-sev-serious">
              {tr('{0} isian perlu dibetulkan', blockingCount)}
            </span>
          ) : null}
          {card ? (
            card.deleteBlock === null ? (
              <Button
                variant="ghost"
                className="ml-auto text-st-breakdown hover:text-st-breakdown"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 /> {tr('Hapus fleet')}
              </Button>
            ) : (
              <span className="ml-auto text-label text-ink-3">
                {card.deleteBlock === 'active'
                  ? tr('Fleet aktif tidak bisa dihapus')
                  : card.deleteBlock === 'seed'
                    ? tr('Fleet bawaan site tidak bisa dihapus')
                    : tr('Sudah punya riwayat, cukup nonaktifkan')}
              </span>
            )
          ) : null}
        </footer>
      </DialogContent>

      <Dialog open={confirmRoute} onOpenChange={setConfirmRoute}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Ubah rute {0}?', card?.name ?? '')}</DialogTitle>
            <DialogDescription>
              {tr(
                '{0} truk menerima perintah penugasan baru di tablet. Truk yang sedang bermuatan buang dulu di titik lama, lalu memakai rute baru.',
                card?.truckIds.length ?? 0,
              )}
              {areaMaterialChanges && loader?.loadArea && material
                ? ` ${tr('Material area front {0} ikut diganti jadi {1} saat disimpan.', loader.loadArea.name, material.name)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmRoute(false)}>
              {tr('Batal')}
            </Button>
            <Button onClick={() => save.mutate(true)} disabled={save.isPending}>
              {tr('Simpan dan kirim perintah')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Hapus {0}?', card?.name ?? '')}</DialogTitle>
            <DialogDescription>
              {tr('Rute {0} dan {1} ikut dihapus.', `R-${card?.id}-HAUL`, `R-${card?.id}-RETURN`)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {tr('Batal')}
            </Button>
            <Button variant="destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>
              {tr('Hapus fleet')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}

function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-label text-sev-serious" role="status">
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

function Fig({
  label,
  value,
  hint,
  valueCls,
}: {
  label: string
  value: string
  hint?: string
  valueCls?: string
}) {
  return (
    <div className="flex flex-col">
      <dt className="text-label text-ink-3">{label}</dt>
      <dd className={cn('text-ui font-semibold text-ink', valueCls)}>{value}</dd>
      {hint ? <dd className="text-label text-ink-2">{hint}</dd> : null}
    </div>
  )
}

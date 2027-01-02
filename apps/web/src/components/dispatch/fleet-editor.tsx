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
import { HAUL_GROUPS, type HaulGroup, type MaterialUnit } from '@fms/shared'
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
import { SearchSelect } from '@/components/ui/search-select'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import {
  type FleetCard,
  type FleetPreview,
  type FleetSaveResult,
  type FleetSetting,
  fleetIssueText,
  MF_BAND_LABEL,
} from '@/lib/fleet-setting'
import { HAUL_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { useUnitsField } from '@/lib/live/store'
import { STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { FleetRouteMap } from './fleet-route-map'
import { matchesText } from './fleet-search'
import { MF_BAND_TEXT } from './fleet-setting'
import { SearchBox } from './search-box'

const EMPTY_DRAFT: FleetDraft = {
  name: '',
  loadGeofenceId: null,
  materialCode: null,
  dumpGeofenceId: null,
  truckIds: [],
  isActive: true,
  haulGroup: null,
}

const draftOf = (f: FleetCard): FleetDraft => ({
  name: f.name,
  loadGeofenceId: f.loadGeofenceId,
  materialCode: f.materialCode,
  dumpGeofenceId: f.dumpGeofenceId,
  truckIds: [...f.truckIds],
  isActive: f.isActive,
  haulGroup: f.haulGroup,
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
      maxTrucks: data.maxTrucks,
      moves: data.moves,
      fleets: data.fleets.map((f) => ({
        id: f.id,
        name: f.name,
        isActive: f.isActive,
        loadGeofenceId: f.loadGeofenceId,
      })),
      fronts: data.fronts.map((f) => ({ id: f.id, nodeId: f.nodeId, isActive: f.isActive })),
      dumps: data.dumps,
      materials: data.materials.map((m) => ({ code: m.code, isActive: m.isActive })),
      trucks: data.trucks.map((t) => ({ ...t, status: stOf[t.unitId] ?? t.status })),
    }),
    [data, card?.id, stOf],
  )
  const issues = useMemo(() => validateFleetDraft(draft, ctx), [draft, ctx])
  const issueOf = (field: FleetIssueField): FleetIssue | undefined => issues.find((i) => i.field === field)
  const front = data.fronts.find((f) => f.id === draft.loadGeofenceId) ?? null
  const text = (i: FleetIssue | undefined) => (i ? fleetIssueText(i, { front: front?.name }) : null)

  const material = data.materials.find((m) => m.code === draft.materialCode) ?? null
  const unit = material ? unitLabel(material.unit as MaterialUnit) : ''

  // pratinjau cuma kalau front, material, dan titik buang lolos; debounce 300 ms
  const previewReady = !issueOf('front') && !issueOf('material') && !issueOf('dump') && !!draft.dumpGeofenceId
  const previewBody = previewReady
    ? {
        loadGeofenceId: draft.loadGeofenceId,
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
    !!card && (draft.loadGeofenceId !== card.loadGeofenceId || draft.dumpGeofenceId !== card.dumpGeofenceId)
  const needsConfirm = routeChanged && card?.isActive && card.truckIds.length > 0
  const areaMaterialChanges = !!front && !!draft.materialCode && front.materialCode !== draft.materialCode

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

  const frontReason = (g: FleetSetting['fronts'][number]): string | null => {
    if (!g.isActive) return fleetIssueText({ field: 'front', code: 'front_inactive' }, { front: g.name })
    if (!g.nodeId) return fleetIssueText({ field: 'front', code: 'load_area_no_node' }, { front: g.name })
    const busy = data.fleets.find((f) => f.isActive && f.id !== card?.id && f.loadGeofenceId === g.id)
    if (busy && draft.isActive)
      return fleetIssueText({ field: 'front', code: 'front_in_use', ref: busy.name }, { front: g.name })
    return null
  }
  // front nonaktif tidak ditawarkan untuk fleet baru, kecuali yang sedang dipilih
  const fronts = data.fronts.filter((g) => g.isActive || g.id === draft.loadGeofenceId)

  const dumps = data.dumps.filter(
    (d) =>
      (d.isActive || d.id === draft.dumpGeofenceId) &&
      (!d.materialCode || !draft.materialCode || d.materialCode === draft.materialCode),
  )

  const truckRows = data.trucks.map((t) => {
    const st = stOf[t.unitId] ?? t.status
    const fit = draft.materialCode ? truckFit(t, null, draft.materialCode) : 'ok'
    const unavailable = t.fleetId !== card?.id && st !== null && UNAVAILABLE_STATUSES.includes(st)
    const reason =
      fit === 'no_payload'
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
                  placeholder={tr('Contoh: Fleet EX-01')}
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

            {/* front loading: kunci fleet (excavator tidak dipantau) */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>
                <LabelText required={!card}>{tr('Front loading')}</LabelText>
              </legend>
              {/* fleet lama terkunci ke front-nya; ganti front = bikin fleet baru */}
              {card ? (
                <div className="flex flex-col rounded-control border border-line bg-surface-2 p-2.5">
                  <span className="text-ui font-semibold text-ink">{card.loadName}</span>
                  {front ? (
                    <span className="text-label text-ink-2 tabular">
                      {tr('Waktu muat {0} mnt per truk', fmtNumber(front.loadMin, 1))}
                    </span>
                  ) : null}
                </div>
              ) : fronts.length === 0 ? (
                <p className="text-label text-ink-2">
                  {tr('Belum ada front loading. Gambar front loading di Site Editor dulu.')}
                </p>
              ) : (
                <div
                  role="radiogroup"
                  aria-label={tr('Front loading')}
                  aria-required
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {fronts.map((g) => {
                    const reason = frontReason(g)
                    const selected = draft.loadGeofenceId === g.id
                    return (
                      <label
                        key={g.id}
                        className={cn(
                          'flex cursor-pointer items-start gap-2 rounded-control border p-2.5',
                          selected ? 'border-accent-line bg-surface-3' : 'border-line bg-surface-2',
                          reason && !selected && 'cursor-not-allowed opacity-60',
                        )}
                      >
                        <input
                          type="radio"
                          name="fleet-front"
                          value={g.id}
                          checked={selected}
                          disabled={!!reason && !selected}
                          aria-label={g.name}
                          onChange={() => {
                            setDraft((d) => ({
                              ...d,
                              loadGeofenceId: g.id,
                              materialCode: materialTouched
                                ? d.materialCode
                                : (g.materialCode ?? data.materials.find((m) => m.isActive)?.code ?? null),
                            }))
                          }}
                          className="mt-1 accent-accent"
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-ui font-semibold text-ink">{g.name}</span>
                          <span className="text-label text-ink-2 tabular">
                            {tr('Waktu muat {0} mnt per truk', fmtNumber(g.loadMin, 1))}
                          </span>
                          {reason ? <span className="text-label text-ink-3">{reason}</span> : null}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
              {front ? (
                <p className="flex items-center gap-1.5 text-label text-ink-2">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  {tr('Front loading di {0}. Waktu muat diatur di Site Editor.', front.name)}
                </p>
              ) : null}
              {issueOf('front') ? <FieldError>{text(issueOf('front'))}</FieldError> : null}
            </fieldset>

            {/* material */}
            <fieldset className={sectionCls}>
              <legend className={legendCls}>
                <LabelText required>Material</LabelText>
              </legend>
              <SearchSelect
                aria-label="Material"
                aria-required
                aria-invalid={!!issueOf('material')}
                className="max-w-xs"
                value={draft.materialCode ?? ''}
                onChange={(v) => {
                  setMaterialTouched(true)
                  set('materialCode', v || null)
                }}
                options={[
                  { value: '', label: tr('Pilih material') },
                  ...data.materials
                    .filter((m) => m.isActive || m.code === draft.materialCode)
                    .map((m) => ({ value: m.code, label: m.name })),
                ]}
              />
              {areaMaterialChanges && front && material ? (
                <p className="flex items-center gap-1.5 text-label text-ink-2">
                  <Info className="size-3.5 shrink-0" aria-hidden />
                  {tr(
                    'Material front loading {0} ikut diganti jadi {1} saat disimpan.',
                    front.name,
                    material.name,
                  )}
                </p>
              ) : null}
              {issueOf('material') ? <FieldError>{text(issueOf('material'))}</FieldError> : null}
            </fieldset>

            {/* kelompok laporan hauling: cuma di site yang membagi internal/eksternal */}
            {data.fleets.some((f) => f.haulGroup) ? (
              <label className={cn(sectionCls, 'max-w-xs')} htmlFor="fleet-haul-group">
                <span className={legendCls}>{tr('Kelompok hauling')}</span>
                <SearchSelect
                  id="fleet-haul-group"
                  aria-label={tr('Kelompok hauling')}
                  value={draft.haulGroup ?? ''}
                  onChange={(v) => set('haulGroup', (v || null) as HaulGroup | null)}
                  options={[
                    { value: '', label: tr('Tidak masuk kelompok') },
                    ...HAUL_GROUPS.map((g) => ({ value: g, label: HAUL_LABEL[g] })),
                  ]}
                />
                <span className="text-label text-ink-3">
                  {tr('Produksi fleet ini masuk ke tab kelompok ini di Performance dan laporan.')}
                </span>
              </label>
            ) : null}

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
              {!draft.materialCode ? (
                <p className="text-label text-ink-3">{tr('Pilih material dulu.')}</p>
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
                        empty: tr('Tidak ada truk dengan payload material ini.'),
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
                  {tr('Pilih alat muat, material, dan dumping point untuk melihat rute.')}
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
                      label={tr('Cycle time tanpa antre')}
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
                'Sampai {0} truk menerima perintah penugasan baru di tablet. Truk yang sedang bermuatan buang dulu di titik lama, lalu memakai rute baru.',
                card?.truckIds.length ?? 0,
              )}
              {areaMaterialChanges && front && material
                ? ` ${tr('Material front loading {0} ikut diganti jadi {1} saat disimpan.', front.name, material.name)}`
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

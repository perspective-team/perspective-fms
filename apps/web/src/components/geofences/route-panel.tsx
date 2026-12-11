'use client'

import { fmtNumber } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { LineString } from 'geojson'
import { Plus, Send, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useFleets, useUnitsMaster } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { notify } from './notify'

type RouteItem = {
  id: string
  name: string
  kind: 'haul' | 'return' | 'facility' | 'custom'
  fleetId: string | null
  fromNode: string | null
  toNode: string | null
  waypoints: { nodeId: string }[]
  lengthM: number | null
  geometry: LineString | null
  used: boolean
}

type Preview = { lengthM: number; etaMin: number; nodeIds: string[]; geometry: LineString }
type Stops = { from: string | null; via: string[]; to: string | null }
type Pick = 'from' | 'to' | 'via'

const KIND_LABEL: Record<RouteItem['kind'], string> = localized(
  localized(
    localized({
      haul: 'Angkut',
      return: 'Kembali',
      facility: 'Fasilitas',
      custom: 'Buatan',
    }),
  ),
)

const NO_STOPS: Stops = { from: null, via: [], to: null }

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

function useNodeNames() {
  return useQuery({
    queryKey: ['road-nodes'],
    queryFn: async () => {
      const res = await fetch('/map/road-nodes.geojson')
      if (!res.ok) throw new Error('Titik road tidak bisa dimuat')
      const fc = (await res.json()) as { features: { properties: { id: string; name: string } }[] }
      return Object.fromEntries(fc.features.map((f) => [f.properties.id, f.properties.name])) as Record<
        string,
        string
      >
    },
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** State editor rute, dipakai bersama oleh daftar (kiri), peta (tengah), dan panel (kanan). */
export function useRouteEditor() {
  const routes = useQuery({ queryKey: ['routes'], queryFn: () => api<RouteItem[]>('/api/site/routes') })
  const names = useNodeNames()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [stops, setStops] = useState<Stops>(NO_STOPS)
  const [pick, setPick] = useState<Pick>('from')
  const [name, setName] = useState('')

  const ready = !!stops.from && !!stops.to && (stops.from !== stops.to || stops.via.length > 0)
  const preview = useQuery({
    queryKey: ['route-preview', stops],
    queryFn: () =>
      api<Preview>('/api/site/routes/preview', {
        method: 'POST',
        json: { from: stops.from, to: stops.to, via: stops.via },
      }),
    enabled: creating && ready,
    retry: false,
  })

  const selected = routes.data?.find((r) => r.id === selectedId) ?? null
  const nodeName = (id: string | null) => (id ? (names.data?.[id] ?? id) : '')

  const startNew = () => {
    setSelectedId(null)
    setCreating(true)
    setStops(NO_STOPS)
    setPick('from')
    setName('')
  }
  const cancel = () => {
    setCreating(false)
    setStops(NO_STOPS)
  }
  const select = (id: string) => {
    setCreating(false)
    setSelectedId(id)
  }

  const onNodeClick = (id: string) => {
    if (!creating) return
    if (pick === 'from') {
      setStops((s) => ({ ...s, from: id }))
      setPick(stops.to ? 'via' : 'to')
    } else if (pick === 'to') {
      setStops((s) => ({ ...s, to: id }))
      setPick('via')
    } else if (id !== stops.from && id !== stops.to && !stops.via.includes(id)) {
      setStops((s) => ({ ...s, via: [...s.via, id] }))
    }
  }

  let hint: string | null = null
  if (creating) {
    hint =
      pick === 'from'
        ? tr('Klik titik asal di peta')
        : pick === 'to'
          ? tr('Klik titik tujuan di peta')
          : tr('Klik titik lain untuk menambah waypoint')
  }

  const line = creating ? (preview.data?.geometry ?? null) : (selected?.geometry ?? null)
  const nodes = creating
    ? ([stops.from, ...stops.via, stops.to].filter(Boolean) as string[])
    : selected
      ? ([selected.fromNode, ...selected.waypoints.map((w) => w.nodeId), selected.toNode].filter(
          Boolean,
        ) as string[])
      : []

  return {
    routes,
    names,
    selected,
    selectedId,
    creating,
    stops,
    setStops,
    pick,
    setPick,
    name,
    setName,
    preview,
    ready,
    startNew,
    cancel,
    select,
    setSelectedId,
    setCreating,
    nodeName,
    onNodeClick,
    hint,
    line,
    nodes,
  }
}

export type RouteEditor = ReturnType<typeof useRouteEditor>

export function RouteList({ editor: e, readOnly = false }: { editor: RouteEditor; readOnly?: boolean }) {
  const q = e.routes
  return (
    <>
      {readOnly ? null : (
        <div className="border-b border-line-subtle p-3">
          <Button size="sm" className="w-full" onClick={e.startNew}>
            <Plus />
            {tr('Rute baru')}
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending ? (
          <div className="p-3">
            <LoadingRows rows={8} />
          </div>
        ) : q.isError ? (
          <div className="p-3">
            <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          </div>
        ) : q.data.length === 0 ? (
          <div className="p-3">
            <EmptyState
              title={tr('Belum ada rute')}
              description={tr('Buat rute baru dari titik di jaringan road.')}
            />
          </div>
        ) : (
          <ul>
            {q.data.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => e.select(r.id)}
                  aria-current={e.selectedId === r.id && !e.creating}
                  className={cn(
                    'block w-full px-3 py-2 text-left',
                    e.selectedId === r.id && !e.creating ? 'bg-surface-3' : 'hover:bg-surface-2',
                  )}
                >
                  <span className="block truncate text-dense text-ink">{r.name}</span>
                  <span className="block truncate text-label text-ink-3">
                    {KIND_LABEL[r.kind]}
                    {r.fleetId ? ` ${r.fleetId}` : ''}
                    {r.lengthM ? `, ${fmtNumber(r.lengthM / 1000, 1)} km` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

function StopRow({
  label,
  value,
  active,
  onPick,
  onClear,
  required,
}: {
  label: string
  value: string
  active: boolean
  onPick: () => void
  onClear?: () => void
  required?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-control border px-3 py-2',
        active ? 'border-accent-line/60 bg-surface-3' : 'border-line',
      )}
    >
      <button type="button" onClick={onPick} className="min-w-0 flex-1 text-left">
        <span className="block text-label text-ink-3">
          <LabelText required={required}>{label}</LabelText>
        </span>
        <span className={cn('block truncate text-dense', value ? 'text-ink' : 'text-ink-3')}>
          {value || (active ? tr('Klik titik di peta') : tr('Belum dipilih'))}
        </span>
      </button>
      {onClear ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr('Hapus {0}', label)}
          onClick={onClear}
        >
          <X />
        </Button>
      ) : null}
    </div>
  )
}

export function RoutePanel({ editor: e, readOnly = false }: { editor: RouteEditor; readOnly?: boolean }) {
  const qc = useQueryClient()

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/api/site/routes', {
        method: 'POST',
        json: { name: e.name.trim(), stops: { from: e.stops.from, to: e.stops.to, via: e.stops.via } },
      }),
    onSuccess: async (r) => {
      notify.success(tr('Rute {0} disimpan', r.id))
      await qc.invalidateQueries({ queryKey: ['routes'] })
      e.setCreating(false)
      e.setSelectedId(r.id)
    },
    onError: (err) => notify.error(errMsg(err, tr('Gagal menyimpan rute'))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/routes/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => {
      notify.success(tr('Rute {0} dihapus', id))
      void qc.invalidateQueries({ queryKey: ['routes'] })
      e.setSelectedId(null)
    },
    onError: (err) => notify.error(errMsg(err, tr('Gagal menghapus rute'))),
  })

  if (e.creating) {
    const p = e.preview
    const problem =
      e.name.trim().length < 3
        ? tr('Isi nama rute minimal 3 huruf.')
        : !e.ready
          ? tr('Pilih titik asal dan tujuan di peta.')
          : p.isError
            ? errMsg(p.error, tr('Rute tidak bisa dihitung'))
            : null
    return (
      <form
        className="flex h-full flex-col"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (!problem && p.data) save.mutate()
        }}
      >
        <div className="border-b border-line-subtle px-4 py-3">
          <h2 className="text-section font-semibold text-ink">{tr('Rute baru')}</h2>
          <p className="text-label text-ink-3">{tr('Sistem mencari jalur tercepat lewat jaringan road.')}</p>
        </div>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
          <label className="flex flex-col gap-1.5 text-label text-ink-2" htmlFor="route-name">
            <LabelText required>{tr('Nama')}</LabelText>
            <Input
              id="route-name"
              aria-required
              value={e.name}
              onChange={(ev) => e.setName(ev.target.value)}
              maxLength={80}
              placeholder={tr('Contoh: Pit Utara ke Workshop lewat J2')}
            />
          </label>
          <StopRow
            label={tr('Asal')}
            value={e.nodeName(e.stops.from)}
            active={e.pick === 'from'}
            onPick={() => e.setPick('from')}
            required
          />
          {e.stops.via.map((id, i) => (
            <StopRow
              key={id}
              label={`Waypoint ${i + 1}`}
              value={e.nodeName(id)}
              active={false}
              onPick={() => e.setPick('via')}
              onClear={() => e.setStops({ ...e.stops, via: e.stops.via.filter((x) => x !== id) })}
            />
          ))}
          <StopRow
            label={tr('Tujuan')}
            value={e.nodeName(e.stops.to)}
            active={e.pick === 'to'}
            onPick={() => e.setPick('to')}
            required
          />
          {e.stops.from && e.stops.to ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={e.pick === 'via'}
              onClick={() => e.setPick('via')}
            >
              <Plus />
              {tr('Tambah titik lewat')}
            </Button>
          ) : null}
          {p.data ? (
            <dl className="grid grid-cols-2 gap-3 rounded-control border border-line p-3">
              <div>
                <dt className="text-label text-ink-3">{tr('Panjang')}</dt>
                <dd className="text-section font-semibold text-ink tabular-nums">
                  {fmtNumber(p.data.lengthM / 1000, 2)} km
                </dd>
              </div>
              <div>
                <dt className="text-label text-ink-3">{tr('Perkiraan waktu')}</dt>
                <dd className="text-section font-semibold text-ink tabular-nums">
                  {tr('{0} menit', fmtNumber(p.data.etaMin, 0))}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-label text-ink-3">{tr('Lewat')}</dt>
                <dd className="text-dense text-ink-2">{p.data.nodeIds.map(e.nodeName).join(', ')}</dd>
              </div>
            </dl>
          ) : p.isFetching ? (
            <LoadingRows rows={2} />
          ) : null}
        </div>
        <div className="flex flex-col gap-2 border-t border-line-subtle px-4 py-3">
          {problem ? (
            <p className="text-label text-sev-serious" role="status">
              {problem}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!!problem || !p.data || save.isPending}>
              {save.isPending ? tr('Menyimpan') : tr('Simpan rute')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={e.cancel}>
              {tr('Batal')}
            </Button>
          </div>
        </div>
      </form>
    )
  }

  const r = e.selected
  if (!r)
    return (
      <div className="p-4">
        <EmptyState
          title={tr('Pilih rute')}
          description={
            readOnly
              ? tr('Pilih rute di daftar untuk melihat jalurnya.')
              : tr('Pilih rute di daftar untuk melihat jalurnya dan mengirim ke unit, atau buat rute baru.')
          }
        />
      </div>
    )

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{r.name}</h2>
        <p className="text-label text-ink-3">
          {r.id}, {KIND_LABEL[r.kind]}
          {r.lengthM ? `, ${fmtNumber(r.lengthM / 1000, 2)} km` : ''}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <dl className="flex flex-col gap-2 text-dense">
          <div>
            <dt className="text-label text-ink-3">{tr('Asal')}</dt>
            <dd className="text-ink">{e.nodeName(r.fromNode)}</dd>
          </div>
          {r.waypoints.length > 0 ? (
            <div>
              <dt className="text-label text-ink-3">Waypoint</dt>
              <dd className="text-ink">{r.waypoints.map((w) => e.nodeName(w.nodeId)).join(', ')}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-label text-ink-3">{tr('Tujuan')}</dt>
            <dd className="text-ink">{e.nodeName(r.toNode)}</dd>
          </div>
        </dl>
        {readOnly ? null : <SendForm routeId={r.id} />}
      </div>
      {!readOnly && r.kind === 'custom' && !r.used ? (
        <div className="border-t border-line-subtle px-4 py-3">
          <Button
            variant="ghost"
            size="sm"
            className="text-st-breakdown hover:text-st-breakdown"
            disabled={remove.isPending}
            onClick={() =>
              void confirm({
                title: tr('Hapus rute {0}?', r.name),
                message: tr(
                  'Rute {0} tidak bisa dikirim ke tablet lagi. Tindakan ini tidak bisa dibatalkan.',
                  r.id,
                ),
                confirmLabel: tr('Hapus rute'),
                destructive: true,
                onConfirm: () => remove.mutateAsync(r.id),
              })
            }
          >
            <Trash2 />
            {tr('Hapus rute')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function SendForm({ routeId }: { routeId: string }) {
  const qc = useQueryClient()
  const units = useUnitsMaster()
  const fleets = useFleets()
  const [target, setTarget] = useState<'unit' | 'fleet'>('unit')
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [fleetId, setFleetId] = useState('')
  const trucks = useMemo(
    () => (units.data ?? []).filter((u) => isHauler(u.cls) || u.cls === 'light_vehicle').map((u) => u.id),
    [units.data],
  )

  const send = useMutation({
    mutationFn: () =>
      api<{ sent: string[]; skipped: { unitId: string; reason: string }[] }>(
        `/api/site/routes/${routeId}/send`,
        {
          method: 'POST',
          json: target === 'unit' ? { unitIds } : { fleetId },
        },
      ),
    onSuccess: (r) => {
      if (r.sent.length) notify.success(tr('Rute dikirim ke {0}', r.sent.join(', ')))
      for (const s of r.skipped) notify.warning(tr('{0} dilewati: {1}', s.unitId, s.reason))
      setUnitIds([])
      void qc.invalidateQueries({ queryKey: ['routes'] })
    },
    onError: (err) => notify.error(errMsg(err, tr('Gagal mengirim rute'))),
  })

  const canSend = target === 'unit' ? unitIds.length > 0 : !!fleetId
  return (
    <section
      className="flex flex-col gap-3 rounded-control border border-line p-3"
      aria-label={tr('Kirim rute')}
    >
      <h3 className="text-dense font-semibold text-ink">{tr('Kirim ke tablet')}</h3>
      <fieldset className="flex gap-1">
        <legend className="sr-only">{tr('Tujuan')}</legend>
        {(
          [
            ['unit', 'Unit'],
            ['fleet', 'Fleet'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={target === k}
            onClick={() => setTarget(k)}
            className={cn(
              'h-8 flex-1 rounded-control border px-3 text-dense',
              target === k
                ? 'border-accent-line/60 bg-surface-3 text-ink'
                : 'border-line text-ink-2 hover:bg-surface-2',
            )}
          >
            {label}
          </button>
        ))}
      </fieldset>
      {target === 'unit' ? (
        <div className="grid max-h-48 grid-cols-3 gap-1 overflow-y-auto">
          {trucks.map((id) => {
            const on = unitIds.includes(id)
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => setUnitIds(on ? unitIds.filter((x) => x !== id) : [...unitIds, id])}
                className={cn(
                  'h-8 rounded-control border text-label tabular-nums',
                  on
                    ? 'border-accent-line bg-accent/15 text-ink'
                    : 'border-line text-ink-2 hover:bg-surface-2',
                )}
              >
                {id}
              </button>
            )
          })}
        </div>
      ) : (
        <select
          value={fleetId}
          onChange={(ev) => setFleetId(ev.target.value)}
          aria-label="Fleet"
          className="h-9 rounded-control border border-line bg-surface-2 px-2 text-ui text-ink"
        >
          <option value="">{tr('Pilih fleet')}</option>
          {(fleets.data ?? [])
            .filter((f) => f.isActive)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
        </select>
      )}
      <p className="text-label text-ink-3">
        {tr(
          'Unit menerima kartu perintah di tablet, jalan lewat rute ini, lalu standby di tujuan menunggu perintah berikutnya.',
        )}
      </p>
      <Button size="sm" disabled={!canSend || send.isPending} onClick={() => send.mutate()}>
        <Send />
        {send.isPending ? tr('Mengirim') : tr('Kirim rute')}
      </Button>
    </section>
  )
}

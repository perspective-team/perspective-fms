'use client'

import { fmtDistance } from '@fms/domain'
import { type UseQueryResult, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Feature, LineString } from 'geojson'
import { Hexagon, PencilLine, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import type { RoadsGeo } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { cn } from '@/lib/utils'
import { smoothLine } from './draw'
import { ListGroup, useCollapsed } from './list-group'
import { notify } from './notify'

export type RoadKind = 'haul' | 'rim' | 'ramp' | 'dump_ramp' | 'access'

export type SegProps = {
  id: string
  road: string
  road_name: string
  kind: RoadKind
  length_m: number
  speed_limit_kmh: number
  width_m: number | null
  two_way: boolean
  source: 'site' | 'editor'
  is_active: boolean
  used: boolean
}

export const KIND_LABEL: Record<RoadKind, string> = localized(
  localized(
    localized({ haul: 'Haul', rim: 'Rim', ramp: 'Ramp', dump_ramp: 'Ramp disposal', access: 'Akses' }),
  ),
)
const KINDS = Object.keys(KIND_LABEL) as RoadKind[]

export type RoadForm = {
  roadCode: string
  roadName: string
  kind: RoadKind
  speedLimitKmh: string
  widthM: string
  twoWay: boolean
  isActive: boolean
}

type LngLat = [number, number]

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** Kode jalan berikutnya yang belum dipakai: JC-01, JC-02, ... */
function nextCode(codes: Set<string>): string {
  for (let i = 1; i < 100; i++) {
    const c = `JC-${String(i).padStart(2, '0')}`
    if (!codes.has(c)) return c
  }
  return ''
}

function formOf(p: SegProps): RoadForm {
  return {
    roadCode: p.road,
    roadName: p.road_name,
    kind: p.kind,
    speedLimitKmh: String(p.speed_limit_kmh),
    widthM: p.width_m == null ? '' : String(p.width_m),
    twoWay: p.two_way,
    isActive: p.is_active,
  }
}

/** State editor jalan, dipakai bersama daftar (kiri), peta (tengah), dan panel (kanan). */
export function useRoadEditor(roads: UseQueryResult<RoadsGeo>) {
  const qc = useQueryClient()
  const segments = useMemo(
    () => (roads.data?.segments.features ?? []) as Feature<LineString, SegProps>[],
    [roads.data],
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [points, setPoints] = useState<LngLat[]>([])
  const [finished, setFinished] = useState(false)
  const [form, setForm] = useState<RoadForm | null>(null)
  // lengkung halus: titik klik dihaluskan jadi kurva, ini yang tampil dan disimpan
  const [smooth, setSmooth] = useState(true)
  const line = useMemo(() => (smooth ? smoothLine(points) : points), [smooth, points])
  const selected = segments.find((s) => s.properties.id === selectedId) ?? null

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['roads'] }),
      qc.invalidateQueries({ queryKey: ['routes'] }),
    ])
  }

  const startNew = () => {
    setSelectedId(null)
    setDrawing(true)
    setFinished(false)
    setPoints([])
    setForm({
      roadCode: nextCode(new Set(segments.map((s) => s.properties.road))),
      roadName: '',
      kind: 'access',
      speedLimitKmh: '20',
      widthM: '15',
      twoWay: true,
      isActive: true,
    })
  }
  const cancel = () => {
    setDrawing(false)
    setFinished(false)
    setPoints([])
    setForm(selected ? formOf(selected.properties) : null)
  }
  const select = (id: string | null) => {
    setDrawing(false)
    setFinished(false)
    setPoints([])
    setSelectedId(id)
    const s = segments.find((x) => x.properties.id === id)
    setForm(s ? formOf(s.properties) : null)
  }
  const addPoint = (p: LngLat) => {
    if (!drawing || finished) return
    setPoints((ps) => [...ps, p])
  }
  /** Ctrl+Z saat menggambar road: titik terakhir dibuang. false = tidak ada yang dibuang. */
  const undoPoint = (): boolean => {
    if (!drawing || finished || points.length === 0) return false
    setPoints((ps) => ps.slice(0, -1))
    return true
  }
  const finish = () => {
    if (drawing && points.length >= 2) setFinished(true)
  }

  const create = useMutation({
    mutationFn: (f: RoadForm) =>
      api<{ id: string; roadCode: string; split: string[] }>('/api/site/roads', {
        method: 'POST',
        json: {
          roadCode: f.roadCode.trim(),
          roadName: f.roadName.trim(),
          kind: f.kind,
          speedLimitKmh: Number(f.speedLimitKmh),
          widthM: Number(f.widthM),
          twoWay: f.twoWay,
          coordinates: line,
        },
      }),
    onSuccess: async (r, f) => {
      notify.success(tr('{0} disimpan dan langsung berlaku', r.roadCode))
      // potongan pertama = ID ruas lama yang dipecah
      for (let i = 0; i < r.split.length; i += 2)
        notify.warning(tr('Ruas {0} dipecah di titik sambungan', r.split[i] ?? ''))
      await invalidate()
      setDrawing(false)
      setFinished(false)
      setPoints([])
      setSelectedId(r.id)
      setForm({ ...f, roadCode: r.roadCode, isActive: true })
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan jalan'))),
  })

  const update = useMutation({
    mutationFn: (v: { id: string; patch: Record<string, unknown> }) =>
      api(`/api/site/roads/${v.id}`, { method: 'PATCH', json: v.patch }),
    onSuccess: async (_r, v) => {
      notify.success(tr('{0} disimpan dan langsung berlaku', v.id))
      await invalidate()
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan jalan'))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/roads/${id}`, { method: 'DELETE' }),
    onSuccess: async (_r, id) => {
      notify.success(tr('{0} dihapus', id))
      await invalidate()
      select(null)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menghapus jalan'))),
  })

  const hint = drawing
    ? finished
      ? null
      : tr(
          'Klik untuk menambah titik jalan. Ujung menempel ke simpul atau ruas dalam 25 m. Klik dua kali atau Enter untuk selesai.',
        )
    : null

  return {
    roads,
    segments,
    selected,
    selectedId,
    drawing,
    finished,
    points,
    smooth,
    setSmooth,
    form,
    setForm,
    startNew,
    cancel,
    select,
    addPoint,
    undoPoint,
    finish,
    create,
    update,
    remove,
    hint,
  }
}

export type RoadEditor = ReturnType<typeof useRoadEditor>

export function RoadList({
  editor: e,
  readOnly = false,
  onNewWaypoint,
}: {
  editor: RoadEditor
  readOnly?: boolean
  /** tombol Way point baru di samping Road baru */
  onNewWaypoint?: () => void
}) {
  const q = e.roads
  const groups = useMemo(() => {
    const by = new Map<string, Feature<LineString, SegProps>[]>()
    for (const s of e.segments) by.set(s.properties.road, [...(by.get(s.properties.road) ?? []), s])
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [e.segments])
  const open = useCollapsed('road', e.selected?.properties.road)
  return (
    <>
      {readOnly ? null : (
        <div className="flex gap-2 border-b border-line-subtle p-3">
          <Button size="sm" className="flex-1" onClick={e.startNew}>
            <Plus />
            {tr('Jalan baru')}
          </Button>
          {onNewWaypoint ? (
            <Button size="sm" variant="secondary" className="flex-1" onClick={onNewWaypoint}>
              <Hexagon />
              {tr('Way point baru')}
            </Button>
          ) : null}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isPending ? (
          <div className="p-3">
            <LoadingRows rows={8} />
          </div>
        ) : failed(q) ? (
          <div className="p-3">
            <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          </div>
        ) : groups.length === 0 ? (
          <div className="p-3">
            <EmptyState
              title={tr('Belum ada jalan')}
              description={tr('Gambar jalan baru dengan tombol di atas.')}
            />
          </div>
        ) : (
          groups.map(([code, segs]) => (
            <ListGroup
              key={code}
              label={segs[0]?.properties.road_name || code}
              count={segs.length}
              open={open.isOpen(code)}
              onToggle={() => open.toggle(code)}
            >
              {segs.map((s) => {
                const p = s.properties
                return (
                  <li
                    key={p.id}
                    className={cn(
                      'flex items-center gap-2 px-3 py-1.5',
                      e.selectedId === p.id ? 'bg-surface-3' : 'hover:bg-surface-2',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => e.select(p.id)}
                      className="min-w-0 flex-1 text-left"
                      aria-current={e.selectedId === p.id}
                    >
                      <span
                        className={cn('block truncate text-dense', p.is_active ? 'text-ink' : 'text-ink-3')}
                      >
                        {p.road} {p.id}
                      </span>
                      <span className="block truncate text-label text-ink-3 tabular-nums">
                        {fmtDistance(p.length_m)}
                        {p.source === 'editor' ? tr(', editor') : ''}
                        {p.is_active ? '' : tr(', nonaktif')}
                      </span>
                    </button>
                    {readOnly ? null : (
                      <Switch
                        size="sm"
                        checked={p.is_active}
                        disabled={e.update.isPending}
                        onCheckedChange={(v) => e.update.mutate({ id: p.id, patch: { isActive: v } })}
                        aria-label={`${p.is_active ? tr('Nonaktifkan') : tr('Aktifkan')} ${p.id}`}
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
  )
}

/** Bar petunjuk di atas peta selama menggambar jalan: langkah, jumlah titik, lengkung halus, selesai/batal. */
export function RoadDrawBar({ editor: e, className }: { editor: RoadEditor; className?: string }) {
  if (!e.drawing || e.finished) return null
  const n = e.points.length
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-accent-line/60 bg-surface-1 px-3 py-2 shadow-lg',
        className,
      )}
    >
      <p className="flex min-w-0 items-center gap-2 text-ui text-ink">
        <PencilLine className="size-4 shrink-0 text-accent-text" aria-hidden />
        <span>
          <span className="font-semibold">{tr('Klik untuk tambah titik.')}</span>{' '}
          {tr('Enter atau klik dua kali untuk selesai. Esc batal.')}
        </span>
      </p>
      <span
        aria-live="polite"
        className="rounded-control bg-surface-3 px-2 py-0.5 text-dense font-semibold text-ink tabular-nums"
      >
        {tr('{0} titik', n)}
      </span>
      <div className="flex items-center gap-2 text-dense text-ink-2">
        <Switch
          size="sm"
          checked={e.smooth}
          onCheckedChange={e.setSmooth}
          aria-label={tr('Lengkung halus')}
        />
        <span aria-hidden>{tr('Lengkung halus')}</span>
      </div>
      <div className="ml-auto flex gap-1.5">
        <Button size="sm" variant="ghost" onClick={e.cancel}>
          {tr('Batal')}
        </Button>
        <Button size="sm" disabled={n < 2} onClick={e.finish}>
          {tr('Selesai')}
        </Button>
      </div>
    </div>
  )
}

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'

function problemOf(f: RoadForm, isNew: boolean): string | null {
  if (isNew && !/^[A-Za-z0-9][A-Za-z0-9-]{1,15}$/.test(f.roadCode.trim()))
    return tr('Kode jalan 2 sampai 16 huruf/angka/strip, mis. JC-01')
  if (f.roadName.trim().length < 1) return tr('Isi nama jalan.')
  const lim = Number(f.speedLimitKmh)
  if (!Number.isInteger(lim) || lim < 5 || lim > 80) return tr('Batas kecepatan 5 sampai 80 km/jam.')
  const w = Number(f.widthM)
  if (!Number.isInteger(w) || w < 4 || w > 60) return tr('Lebar jalan 4 sampai 60 m.')
  return null
}

export function RoadPanel({ editor: e, readOnly = false }: { editor: RoadEditor; readOnly?: boolean }) {
  if (e.drawing && !e.finished)
    return (
      <div className="p-4">
        <EmptyState title={tr('Gambar jalan')} description={e.hint ?? ''} />
        <p className="mt-3 text-label text-ink-3 tabular-nums">{tr('{0} titik', e.points.length)}</p>
        <Button variant="ghost" size="sm" className="mt-2" onClick={e.cancel}>
          {tr('Batal')}
        </Button>
      </div>
    )
  const s = e.selected?.properties ?? null
  if (!e.drawing && !s)
    return (
      <div className="p-4">
        <EmptyState
          title={tr('Pilih jalan')}
          description={
            readOnly
              ? tr('Klik ruas di daftar untuk melihat detailnya.')
              : tr('Klik ruas di daftar untuk mengubah, atau gambar jalan baru.')
          }
        />
      </div>
    )
  if (readOnly && s) {
    const rows: [string, string][] = [
      [tr('Kode jalan'), s.road],
      [tr('Nama jalan'), s.road_name],
      [tr('Jenis'), KIND_LABEL[s.kind] ?? s.kind],
      [tr('Panjang'), fmtDistance(s.length_m)],
      [tr('Batas kecepatan'), tr('{0} km/jam', s.speed_limit_kmh)],
      [tr('Sumber'), s.source === 'editor' ? tr('Editor') : tr('Site')],
      [tr('Status'), s.is_active ? tr('Aktif') : tr('Nonaktif')],
    ]
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-line-subtle px-4 py-3">
          <h2 className="text-section font-semibold text-ink">{s.road_name}</h2>
          <p className="text-label text-ink-3">{s.id}</p>
        </div>
        <dl className="flex flex-col gap-2 px-4 py-4 text-dense">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-label text-ink-3">{k}</dt>
              <dd className="text-ink tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    )
  }
  const f = e.form
  if (!f) return null
  const isNew = e.drawing
  const set = <K extends keyof RoadForm>(k: K, v: RoadForm[K]) => e.setForm({ ...f, [k]: v })
  const problem = problemOf(f, isNew)
  const saving = e.create.isPending || e.update.isPending
  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (problem) return
        if (isNew) e.create.mutate(f)
        else if (s)
          e.update.mutate({
            id: s.id,
            patch: {
              roadName: f.roadName.trim(),
              kind: f.kind,
              speedLimitKmh: Number(f.speedLimitKmh),
              widthM: Number(f.widthM),
              twoWay: f.twoWay,
              isActive: f.isActive,
            },
          })
      }}
    >
      <div className="flex flex-col gap-1 border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">
          {isNew ? tr('Jalan baru') : f.roadName || s?.id}
        </h2>
        <p className="text-label text-ink-3 tabular-nums">
          {isNew
            ? tr('{0} titik, ujung menempel ke jalan saat disimpan', e.points.length)
            : `${s?.id}, ${fmtDistance(s?.length_m)}, ${s?.source === 'editor' ? tr('Editor') : tr('Site')}`}
        </p>
        {isNew ? null : (
          <p className="text-label text-ink-3">
            {tr(
              'Seret titik putih di garis untuk menggeser engsel road, klik kanan titik untuk menghapusnya.',
            )}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <label className={fieldCls} htmlFor="road-code">
          <LabelText required={isNew}>{tr('Kode jalan')}</LabelText>
          <Input
            id="road-code"
            placeholder={tr('Contoh: H1')}
            aria-required={isNew}
            value={f.roadCode}
            disabled={!isNew}
            onChange={(ev) => set('roadCode', ev.target.value.toUpperCase())}
            maxLength={16}
          />
        </label>
        <label className={fieldCls} htmlFor="road-name">
          <LabelText required>{tr('Nama jalan')}</LabelText>
          <Input
            id="road-name"
            placeholder={tr('Contoh: Jalan hauling utama')}
            aria-required
            value={f.roadName}
            onChange={(ev) => set('roadName', ev.target.value)}
            maxLength={60}
          />
        </label>
        <div className={fieldCls}>
          <LabelText required>{tr('Jenis')}</LabelText>
          <SearchSelect<RoadKind>
            aria-label={tr('Jenis')}
            value={f.kind}
            onChange={(v) => set('kind', v)}
            options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={fieldCls} htmlFor="road-limit">
            <LabelText required>{tr('Batas kecepatan (km/jam)')}</LabelText>
            <Input
              id="road-limit"
              placeholder={tr('Contoh: 40')}
              aria-required
              inputMode="numeric"
              value={f.speedLimitKmh}
              onChange={(ev) => set('speedLimitKmh', ev.target.value.replace(/\D/g, '').slice(0, 2))}
              className="tabular-nums"
            />
          </label>
          <label className={fieldCls} htmlFor="road-width">
            <LabelText required>{tr('Lebar (m)')}</LabelText>
            <Input
              id="road-width"
              placeholder={tr('Contoh: 25')}
              aria-required
              inputMode="numeric"
              value={f.widthM}
              onChange={(ev) => set('widthM', ev.target.value.replace(/\D/g, '').slice(0, 2))}
              className="tabular-nums"
            />
          </label>
        </div>
        <div className="flex items-center justify-between gap-3 text-ui text-ink">
          {tr('Dua arah')}
          <Switch checked={f.twoWay} onCheckedChange={(v) => set('twoWay', v)} aria-label={tr('Dua arah')} />
        </div>
        {isNew ? (
          <div className="flex items-center justify-between gap-3 text-ui text-ink">
            <span>
              {tr('Lengkung halus')}
              <span className="block text-label text-ink-3">
                {tr('Titik klik dihaluskan jadi tikungan, ujung tetap di titik yang sama')}
              </span>
            </span>
            <Switch checked={e.smooth} onCheckedChange={e.setSmooth} aria-label={tr('Lengkung halus')} />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-ui text-ink">
            <span>
              {tr('Aktif')}
              <span className="block text-label text-ink-3">
                {tr('Kalau nonaktif, jalan ini tidak dipakai untuk rute')}
              </span>
            </span>
            <Switch
              checked={f.isActive}
              onCheckedChange={(v) => set('isActive', v)}
              aria-label={tr('Aktif')}
            />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 border-t border-line-subtle px-4 py-3">
        {problem ? (
          <p className="text-label text-sev-serious" role="status">
            {problem}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={!!problem || saving}>
            {saving ? tr('Menyimpan') : tr('Simpan')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={e.cancel}>
            {tr('Batal')}
          </Button>
          {!isNew && s?.source === 'editor' && !s.used ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto text-st-breakdown hover:text-st-breakdown"
              disabled={e.remove.isPending}
              onClick={() =>
                void confirm({
                  title: tr('Hapus ruas {0}?', s.id),
                  message: tr(
                    'Ruas {0} di jalan {1} hilang dari peta, rute, dan simulator. Tindakan ini tidak bisa dibatalkan.',
                    s.id,
                    s.road_name,
                  ),
                  confirmLabel: tr('Hapus jalan'),
                  destructive: true,
                  onConfirm: () => e.remove.mutateAsync(s.id),
                })
              }
            >
              <Trash2 />
              {tr('Hapus jalan')}
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  )
}

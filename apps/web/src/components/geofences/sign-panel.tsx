'use client'

import { alongRoute } from '@fms/domain'
import { SIGN_TYPES, type SignType } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Feature, LineString } from 'geojson'
import { Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { signIconUrl } from '@/components/map/icons'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { type SearchOption, SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { type SignProps, useRoads } from '@/lib/queries'
import { readThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import { SIGN_LABEL } from './labels'
import { ListGroup, useCollapsed } from './list-group'
import { notify } from './notify'

type Direction = SignProps['direction']
type Form = { signType: SignType; speedLimitKmh: string; label: string; direction: Direction }
const EMPTY_FORM: Form = { signType: 'speed_limit', speedLimitKmh: '', label: '', direction: 'both' }

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** Teks rambu di daftar: jenis + angka batas atau teks. */
export function signText(p: Pick<SignProps, 'sign_type' | 'speed_limit_kmh' | 'label'>) {
  const extra = p.sign_type === 'speed_limit' ? p.speed_limit_kmh : p.label
  return extra != null && extra !== '' ? `${SIGN_LABEL[p.sign_type]} ${extra}` : SIGN_LABEL[p.sign_type]
}

/** Rambu: daftar (dari `/api/site/roads`), titik baru (klik di jalan), ubah, hapus. */
export function useSignEditor() {
  const qc = useQueryClient()
  const roads = useRoads()
  const [placing, setPlacing] = useState(false)
  const [point, setPoint] = useState<[number, number] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const signs = roads.data?.signs.features ?? []
  const selected = signs.find((f) => f.properties.id === selectedId)?.properties ?? null

  const nodeName = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of roads.data?.nodes.features ?? [])
      m.set(String(f.properties?.id), String(f.properties?.name))
    return (id: string) => m.get(id) ?? id
  }, [roads.data])

  /** Ruas aktif terdekat (<= 30 m) dari titik klik, cuma untuk nama arah di form (server yang menempelkan). */
  const pointSegment = useMemo(() => {
    if (!point || !roads.data) return null
    let best: { from: string; to: string; offM: number } | null = null
    for (const f of roads.data.segments.features as Feature<LineString, Record<string, unknown>>[]) {
      if (f.properties.is_active === false) continue
      const r = alongRoute(f.geometry.coordinates as [number, number][], point[0], point[1])
      if (r && r.offM <= 30 && (!best || r.offM < best.offM))
        best = { from: String(f.properties.from_node), to: String(f.properties.to_node), offM: r.offM }
    }
    return best
  }, [point, roads.data])

  const ends = selected ? { from: selected.from_node, to: selected.to_node } : pointSegment

  const invalidate = () => qc.invalidateQueries({ queryKey: ['roads'] })

  const startNew = () => {
    setSelectedId(null)
    setPlacing(true)
    setPoint(null)
    setForm(EMPTY_FORM)
  }
  const cancel = () => {
    setPlacing(false)
    setPoint(null)
  }
  const select = (id: string | null) => {
    cancel()
    setSelectedId(id)
    const p = signs.find((f) => f.properties.id === id)?.properties
    if (p)
      setForm({
        signType: p.sign_type,
        speedLimitKmh: p.speed_limit_kmh != null ? String(p.speed_limit_kmh) : '',
        label: p.label ?? '',
        direction: p.direction,
      })
  }
  const onMapClick = (p: [number, number]) => {
    if (placing) setPoint(p)
  }
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  const body = () => ({
    signType: form.signType,
    direction: form.direction,
    ...(form.signType === 'speed_limit' && form.speedLimitKmh
      ? { speedLimitKmh: Number(form.speedLimitKmh) }
      : {}),
    ...(form.label.trim() ? { label: form.label.trim() } : {}),
  })

  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/api/site/road-signs', {
        method: 'POST',
        json: { lon: point?.[0], lat: point?.[1], ...body() },
      }),
    onSuccess: async (r) => {
      notify.success(tr('{0} disimpan, langsung dipakai worker dan tablet', r.id))
      await invalidate()
      cancel()
      setSelectedId(r.id)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan rambu'))),
  })

  const update = useMutation({
    mutationFn: (id: string) =>
      api<{ id: string }>(`/api/site/road-signs/${id}`, {
        method: 'PATCH',
        json: {
          ...body(),
          speedLimitKmh:
            form.signType === 'speed_limit' && form.speedLimitKmh ? Number(form.speedLimitKmh) : null,
          label: form.label.trim() || null,
        },
      }),
    onSuccess: async (r) => {
      notify.success(tr('{0} disimpan, langsung dipakai worker dan tablet', r.id))
      await invalidate()
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan rambu'))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/road-signs/${id}`, { method: 'DELETE' }),
    onSuccess: async (_r, id) => {
      notify.success(tr('{0} dihapus', id))
      await invalidate()
      setSelectedId(null)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menghapus rambu'))),
  })

  const hint =
    placing && !point ? tr('Klik di road untuk menaruh rambu. Titik menempel ke road dalam 30 m.') : null
  return {
    roads,
    signs,
    placing,
    point,
    form,
    set,
    selected,
    selectedId,
    ends,
    nodeName,
    startNew,
    cancel,
    select,
    onMapClick,
    create,
    update,
    remove,
    hint,
  }
}

export type SignEditor = ReturnType<typeof useSignEditor>

export function SignList({ editor: e, readOnly = false }: { editor: SignEditor; readOnly?: boolean }) {
  const q = e.roads
  const groups = useMemo(() => {
    const m = new Map<string, SignProps[]>()
    for (const f of e.signs) {
      const list = m.get(f.properties.road) ?? []
      list.push(f.properties)
      m.set(f.properties.road, list)
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [e.signs])
  const open = useCollapsed('sign', e.selected?.road)
  return (
    <div className="border-b border-line-subtle">
      <p className="px-3 pt-3 text-label font-medium text-ink-2">{tr('Rambu')}</p>
      {q.isPending ? (
        <div className="p-3">
          <LoadingRows rows={3} />
        </div>
      ) : q.isError ? (
        <div className="p-3">
          <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        </div>
      ) : groups.length === 0 ? (
        <p className="px-3 py-2 text-label text-ink-3">
          {readOnly
            ? tr('Belum ada rambu. Rambu dibuat di Site Editor.')
            : tr('Belum ada rambu. Tambah dengan tombol di atas.')}
        </p>
      ) : (
        <div className="pb-1">
          {groups.map(([road, list]) => (
            <ListGroup
              key={road}
              label={road}
              count={list.length}
              open={open.isOpen(road)}
              onToggle={() => open.toggle(road)}
            >
              {list.map((s) => (
                <li key={s.id} className={cn(e.selectedId === s.id ? 'bg-surface-3' : 'hover:bg-surface-2')}>
                  <button
                    type="button"
                    onClick={() => e.select(s.id)}
                    className="w-full px-3 py-1.5 text-left"
                    aria-current={e.selectedId === s.id}
                  >
                    <span className="block truncate text-dense text-ink tabular-nums">{signText(s)}</span>
                    <span className="block truncate text-label text-ink-3">
                      {s.id} {s.segment_id}
                      {s.source === 'dxf' ? tr(', dari DXF') : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ListGroup>
          ))}
        </div>
      )}
    </div>
  )
}

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'
const selectCls =
  'h-9 rounded-control border border-line bg-surface-2 px-2 text-ui text-ink focus-visible:outline-2 focus-visible:outline-accent-line'

// ikon digambar sekali per sesi, sama dengan ikon rambu di peta (warna rambu tidak ikut tema)
let signIcons: Record<string, string> | null = null

/** Opsi jenis rambu: ikon peta + nama. */
function signOptions(): SearchOption<SignType>[] {
  if (!signIcons) {
    const c = readThemeColors()
    signIcons = Object.fromEntries(SIGN_TYPES.map((t) => [t, signIconUrl(t, c)]))
  }
  const icons = signIcons
  return SIGN_TYPES.map((t) => ({
    value: t,
    label: SIGN_LABEL[t],
    icon: <img src={icons[t]} alt="" aria-hidden width={20} height={20} className="size-5 shrink-0" />,
  }))
}

const DIRECTION_LABEL = { both: 'Dua arah', forward: 'Searah ruas', reverse: 'Berlawanan' } as const

function directionText(
  d: Direction,
  ends: { from: string; to: string } | null,
  name: (id: string) => string,
) {
  if (d === 'both' || !ends) return tr(DIRECTION_LABEL[d])
  const [a, b] = d === 'forward' ? [ends.from, ends.to] : [ends.to, ends.from]
  return tr('{0} ({1} ke {2})', tr(DIRECTION_LABEL[d]), name(a), name(b))
}

export function SignPanel({ editor: e, readOnly = false }: { editor: SignEditor; readOnly?: boolean }) {
  const s = e.selected
  if (!e.placing && !s) return null
  if (readOnly && s)
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-line-subtle px-4 py-3">
          <h2 className="text-section font-semibold text-ink tabular-nums">{signText(s)}</h2>
          <p className="text-label text-ink-3">{s.id}</p>
        </div>
        <dl className="flex flex-col gap-2 px-4 py-4 text-dense">
          <Info term={tr('Jenis rambu')} value={SIGN_LABEL[s.sign_type]} />
          {s.sign_type === 'speed_limit' ? (
            <Info term={tr('Batas speed (km/jam)')} value={String(s.speed_limit_kmh)} />
          ) : null}
          {s.label ? <Info term={tr('Teks')} value={s.label} /> : null}
          <Info term={tr('Arah')} value={directionText(s.direction, e.ends, e.nodeName)} />
          <Info term={tr('Lokasi road')} value={`${s.road} ${s.segment_id}`} />
          <Info term={tr('Sumber')} value={s.source === 'dxf' ? tr('Import DXF') : tr('Site Editor')} />
        </dl>
      </div>
    )
  const isNew = e.placing
  const f = e.form
  const busy = e.create.isPending || e.update.isPending
  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (isNew) {
          if (e.point) e.create.mutate()
        } else if (s) e.update.mutate(s.id)
      }}
    >
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink tabular-nums">
          {isNew ? tr('Rambu baru') : s ? signText(s) : ''}
        </h2>
        <p className="text-label text-ink-3">
          {isNew
            ? e.point
              ? tr('Titik menempel ke road terdekat (maks 30 m) saat disimpan')
              : e.hint
            : `${s?.id}, ${s?.road} ${s?.segment_id}`}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <div className={fieldCls}>
          <LabelText required>{tr('Jenis rambu')}</LabelText>
          <SearchSelect
            aria-label={tr('Jenis rambu')}
            aria-required
            value={f.signType}
            options={signOptions()}
            onChange={(v) => e.set('signType', v)}
          />
        </div>
        {f.signType === 'speed_limit' ? (
          <label className={fieldCls} htmlFor="sign-limit">
            <LabelText required>{tr('Batas speed (km/jam)')}</LabelText>
            <Input
              id="sign-limit"
              aria-required
              inputMode="numeric"
              value={f.speedLimitKmh}
              onChange={(ev) => e.set('speedLimitKmh', ev.target.value.replace(/\D/g, '').slice(0, 2))}
              className="tabular-nums"
            />
          </label>
        ) : null}
        <label className={fieldCls} htmlFor="sign-label">
          <LabelText required={f.signType === 'text'}>{tr('Teks')}</LabelText>
          <Input
            id="sign-label"
            aria-required={f.signType === 'text'}
            value={f.label}
            onChange={(ev) => e.set('label', ev.target.value)}
            maxLength={40}
            placeholder={f.signType === 'text' ? tr('Wajib untuk teks bebas') : tr('Boleh kosong')}
          />
        </label>
        <label className={fieldCls}>
          <LabelText required>{tr('Arah')}</LabelText>
          <select
            aria-required
            className={selectCls}
            value={f.direction}
            onChange={(ev) => e.set('direction', ev.target.value as Direction)}
          >
            {(['both', 'forward', 'reverse'] as const).map((d) => (
              <option key={d} value={d}>
                {directionText(d, e.ends, e.nodeName)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2 border-t border-line-subtle px-4 py-3">
        <Button type="submit" size="sm" disabled={(isNew && !e.point) || busy}>
          {busy ? tr('Menyimpan') : tr('Simpan')}
        </Button>
        {isNew ? (
          <Button type="button" variant="ghost" size="sm" onClick={e.cancel}>
            {tr('Batal')}
          </Button>
        ) : s ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto text-st-breakdown hover:text-st-breakdown"
            disabled={e.remove.isPending}
            onClick={() =>
              void confirm({
                title: tr('Hapus rambu {0}?', signText(s)),
                message: tr(
                  'Rambu {0} di {1} hilang dari peta dan tablet. Tindakan ini tidak bisa dibatalkan.',
                  s.id,
                  s.road,
                ),
                confirmLabel: tr('Hapus rambu'),
                destructive: true,
                onConfirm: () => e.remove.mutateAsync(s.id),
              })
            }
          >
            <Trash2 />
            {tr('Hapus rambu')}
          </Button>
        ) : null}
      </div>
    </form>
  )
}

function Info({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt className="text-label text-ink-3">{term}</dt>
      <dd className="text-ink tabular-nums">{value}</dd>
    </div>
  )
}

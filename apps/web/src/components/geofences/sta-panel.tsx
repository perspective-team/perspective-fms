'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { cn } from '@/lib/utils'
import { notify } from './notify'

type StaItem = {
  id: string
  label: string
  segmentId: string
  road: string
  offsetM: number
  isActive: boolean
  lon: number
  lat: number
}

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** STA manual: daftar, titik baru (klik di jalan), hapus. Rambu menyusul di tab yang sama (S5). */
export function useStaEditor() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['road-points'], queryFn: () => api<StaItem[]>('/api/site/road-points') })
  const [placing, setPlacing] = useState(false)
  const [point, setPoint] = useState<[number, number] | null>(null)
  const [label, setLabel] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = list.data?.find((s) => s.id === selectedId) ?? null

  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['road-points'] }),
      qc.invalidateQueries({ queryKey: ['roads'] }),
    ])

  const startNew = () => {
    setSelectedId(null)
    setPlacing(true)
    setPoint(null)
    setLabel('')
  }
  const cancel = () => {
    setPlacing(false)
    setPoint(null)
  }
  const select = (id: string | null) => {
    cancel()
    setSelectedId(id)
  }
  const onMapClick = (p: [number, number]) => {
    if (placing) setPoint(p)
  }

  const create = useMutation({
    mutationFn: () =>
      api<{ id: string; label: string }>('/api/site/road-points', {
        method: 'POST',
        json: { lon: point?.[0], lat: point?.[1], ...(label.trim() ? { label: label.trim() } : {}) },
      }),
    onSuccess: async (r) => {
      notify.success(tr('{0} disimpan dan langsung berlaku', r.label))
      await invalidate()
      cancel()
      setSelectedId(r.id)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan STA'))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/road-points/${id}`, { method: 'DELETE' }),
    onSuccess: async (_r, id) => {
      notify.success(tr('{0} dihapus', id))
      await invalidate()
      setSelectedId(null)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menghapus STA'))),
  })

  const hint = placing && !point ? tr('Klik di jalan untuk menaruh STA manual') : null
  return {
    list,
    placing,
    point,
    label,
    setLabel,
    selected,
    selectedId,
    startNew,
    cancel,
    select,
    onMapClick,
    create,
    remove,
    hint,
  }
}

export type StaEditor = ReturnType<typeof useStaEditor>

export function StaList({
  editor: e,
  readOnly = false,
  actions,
  top,
}: {
  editor: StaEditor
  readOnly?: boolean
  /** tombol lain di baris Tambah STA (Tambah rambu, Import DXF) */
  actions?: ReactNode
  /** isi di atas daftar STA, ikut digulir (daftar rambu) */
  top?: ReactNode
}) {
  const q = e.list
  return (
    <>
      {readOnly ? null : (
        <div className="flex flex-wrap gap-2 border-b border-line-subtle p-3">
          {actions}
          <Button size="sm" className="flex-1" onClick={e.startNew}>
            <Plus />
            {tr('Tambah STA')}
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {top}
        <p className="px-3 pt-3 text-label font-medium text-ink-2">{tr('STA manual')}</p>
        <p className="px-3 text-label text-ink-3">
          {tr('STA otomatis tiap 50 m per jalan tampil di peta. Di sini STA manual.')}
        </p>
        {q.isPending ? (
          <div className="p-3">
            <LoadingRows rows={4} />
          </div>
        ) : failed(q) ? (
          <div className="p-3">
            <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          </div>
        ) : q.data.length === 0 ? (
          <div className="p-3">
            <EmptyState
              title={tr('Belum ada STA manual')}
              description={
                readOnly
                  ? tr('STA manual dibuat di Site Editor.')
                  : tr('Belum ada STA manual. Tambah dengan tombol di atas.')
              }
            />
          </div>
        ) : (
          <ul className="pt-2">
            {q.data.map((s) => (
              <li key={s.id} className={cn(e.selectedId === s.id ? 'bg-surface-3' : 'hover:bg-surface-2')}>
                <button
                  type="button"
                  onClick={() => e.select(s.id)}
                  className="w-full px-3 py-1.5 text-left"
                  aria-current={e.selectedId === s.id}
                >
                  <span className={cn('block truncate text-dense', s.isActive ? 'text-ink' : 'text-ink-3')}>
                    {s.label}
                  </span>
                  <span className="block truncate text-label text-ink-3">
                    {s.road} {s.segmentId}
                    {s.isActive ? '' : tr(', nonaktif')}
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

export function StaPanel({ editor: e, readOnly = false }: { editor: StaEditor; readOnly?: boolean }) {
  if (e.placing)
    return (
      <form
        className="flex h-full flex-col"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (e.point) e.create.mutate()
        }}
      >
        <div className="border-b border-line-subtle px-4 py-3">
          <h2 className="text-section font-semibold text-ink">{tr('STA manual baru')}</h2>
          <p className="text-label text-ink-3">
            {e.point ? tr('Titik menempel ke jalan terdekat (maks 30 m) saat disimpan') : e.hint}
          </p>
        </div>
        <div className="flex flex-1 flex-col gap-4 px-4 py-4">
          <label className="flex flex-col gap-1.5 text-label text-ink-2" htmlFor="sta-label">
            {tr('Label STA')}
            <Input
              id="sta-label"
              value={e.label}
              onChange={(ev) => e.setLabel(ev.target.value)}
              maxLength={30}
              placeholder={tr('Kosong = STA di posisi itu')}
            />
          </label>
        </div>
        <div className="flex items-center gap-2 border-t border-line-subtle px-4 py-3">
          <Button type="submit" size="sm" disabled={!e.point || e.create.isPending}>
            {e.create.isPending ? tr('Menyimpan') : tr('Simpan')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={e.cancel}>
            {tr('Batal')}
          </Button>
        </div>
      </form>
    )
  const s = e.selected
  if (!s)
    return (
      <div className="p-4">
        <EmptyState
          title={tr('Pilih STA')}
          description={tr('Klik STA manual di daftar untuk melihat detailnya.')}
        />
      </div>
    )
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{s.label}</h2>
        <p className="text-label text-ink-3">{s.id}</p>
      </div>
      <dl className="flex flex-col gap-2 px-4 py-4 text-dense">
        <div>
          <dt className="text-label text-ink-3">{tr('Jalan|road')}</dt>
          <dd className="text-ink">
            {s.road} {s.segmentId}
          </dd>
        </div>
      </dl>
      {readOnly ? null : (
        <div className="mt-auto border-t border-line-subtle px-4 py-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-st-breakdown hover:text-st-breakdown"
            disabled={e.remove.isPending}
            onClick={() =>
              void confirm({
                title: tr('Hapus STA {0}?', s.label),
                message: tr(
                  'STA manual di {0} {1} hilang dari peta dan tablet. Tindakan ini tidak bisa dibatalkan.',
                  s.road,
                  s.segmentId,
                ),
                confirmLabel: tr('Hapus STA'),
                destructive: true,
                onConfirm: () => e.remove.mutateAsync(s.id),
              })
            }
          >
            <Trash2 />
            {tr('Hapus STA')}
          </Button>
        </div>
      )}
    </div>
  )
}

'use client'

import { WAYPOINT_COLORS, type WaypointColor } from '@fms/shared'
import { type UseQueryResult, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Feature, Point } from 'geojson'
import { Check, Hexagon, MapPin } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { MATERIAL_COLOR_NAME } from '@/lib/material-text'
import type { RoadsGeo } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { notify } from './notify'

type NodeProps = {
  id: string
  kind: string
  name: string
  source: string
  color: string | null
  degree?: number
}

/** Kelas Tailwind per token way point (warna lewat token, tanpa hex). */
const SWATCH: Record<WaypointColor, string> = {
  'gf-waypoint': 'bg-gf-waypoint',
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  'chart-4': 'bg-chart-4',
  'chart-5': 'bg-chart-5',
  'chart-6': 'bg-chart-6',
}

const DEFAULT_NAME = localized({ v: 'Bawaan' })

const colorName = (c: WaypointColor) =>
  c === 'gf-waypoint' ? DEFAULT_NAME.v : MATERIAL_COLOR_NAME[c as keyof typeof MATERIAL_COLOR_NAME]

const KIND_LABEL: Record<string, string> = localized({
  waypoint: 'Way point',
  junction: 'Persimpangan',
  loading_point: 'Front loading',
  dump_point: 'Dumping point',
  facility: 'Fasilitas',
  pit_exit: 'Keluar pit',
  checkpoint: 'Checkpoint',
})

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/**
 * Way point di tab Road: pilih (klik hexagon) untuk ganti warna, atau taruh yang baru di atas road.
 * Menggeser tetap lewat seret hexagon (editor-view `moveNode`), bukan dari sini.
 */
export function useWaypointEditor(roads: UseQueryResult<RoadsGeo>) {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const selected =
    (roads.data?.nodes.features.find((f) => f.properties?.id === selectedId) as
      | Feature<Point, NodeProps>
      | undefined) ?? null

  const create = useMutation({
    mutationFn: (p: [number, number]) =>
      api<{ id: string }>('/api/site/road-nodes', { method: 'POST', json: { lon: p[0], lat: p[1] } }),
    onSuccess: async (r) => {
      notify.success(tr('Way point {0} dibuat', r.id))
      setAdding(false)
      await qc.invalidateQueries({ queryKey: ['roads'] })
      setSelectedId(r.id)
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal membuat way point'))),
  })

  const setColor = useMutation({
    mutationFn: (v: { id: string; color: WaypointColor | null }) =>
      api<{ id: string }>(`/api/site/road-nodes/${v.id}`, { method: 'PATCH', json: { color: v.color } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roads'] })
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal mengganti warna way point'))),
  })

  return {
    selectedId,
    selected,
    adding,
    create,
    setColor,
    select: (id: string | null) => {
      setSelectedId(id)
      if (id) setAdding(false)
    },
    startAdd: () => {
      setSelectedId(null)
      setAdding(true)
    },
    cancel: () => setAdding(false),
    /** klik peta saat alat way point aktif */
    onMapClick: (p: [number, number]) => {
      if (!create.isPending) create.mutate(p)
    },
  }
}

export type WaypointEditor = ReturnType<typeof useWaypointEditor>

/** Bar petunjuk di atas peta selama menaruh way point baru. */
export function WaypointAddBar({ editor: e, className }: { editor: WaypointEditor; className?: string }) {
  if (!e.adding) return null
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-accent-line/60 bg-surface-1 px-3 py-2 shadow-lg',
        className,
      )}
    >
      <p className="flex min-w-0 items-center gap-2 text-ui text-ink">
        <MapPin className="size-4 shrink-0 text-accent-text" aria-hidden />
        <span>
          <span className="font-semibold">{tr('Klik di garis jalan untuk menaruh way point.')}</span>{' '}
          {tr('Ruas dipecah di titik itu. Esc batal.')}
        </span>
      </p>
      <Button size="sm" variant="ghost" className="ml-auto" onClick={e.cancel}>
        {tr('Batal')}
      </Button>
    </div>
  )
}

/** Panel kanan: detail way point terpilih + pemilih warna. */
export function WaypointPanel({
  editor: e,
  readOnly = false,
}: {
  editor: WaypointEditor
  readOnly?: boolean
}) {
  if (e.adding)
    return (
      <div className="p-4">
        <EmptyState
          title={tr('Way point baru')}
          description={tr('Klik di garis jalan untuk menaruh way point. Ruas dipecah di titik itu.')}
        />
        <Button variant="ghost" size="sm" className="mt-2" onClick={e.cancel}>
          {tr('Batal')}
        </Button>
      </div>
    )
  const s = e.selected?.properties
  if (!s) return null
  const [lon = 0, lat = 0] = e.selected?.geometry.coordinates ?? []
  const current = (s.color ?? 'gf-waypoint') as WaypointColor
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-2 border-b border-line-subtle px-4 py-3">
        <Hexagon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-section font-semibold text-ink">{s.name}</h2>
          <p className="text-label text-ink-3">
            {s.id}, {KIND_LABEL[s.kind] ?? s.kind}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => e.select(null)}>
          {tr('Tutup')}
        </Button>
      </div>
      <div className="flex flex-col gap-4 px-4 py-4">
        <dl className="text-dense">
          <dt className="text-label text-ink-3">{tr('Posisi')}</dt>
          <dd className="text-ink tabular-nums">
            {lat.toFixed(6)}, {lon.toFixed(6)}
          </dd>
        </dl>
        {readOnly ? null : (s.degree ?? (s.kind === 'junction' ? 3 : 0)) >= 3 ? (
          <p className="text-label text-ink-3">
            {tr('Persimpangan selalu tampil sebagai titik persimpangan, tanpa pilihan warna.')}
          </p>
        ) : (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-label text-ink-2">{tr('Warna')}</legend>
            <div role="radiogroup" aria-label={tr('Warna way point')} className="grid grid-cols-2 gap-2">
              {WAYPOINT_COLORS.map((c) => {
                const checked = current === c
                return (
                  // biome-ignore lint/a11y/useSemanticElements: radiogroup swatch kustom dengan label
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={e.setColor.isPending}
                    onClick={() =>
                      !checked && e.setColor.mutate({ id: s.id, color: c === 'gf-waypoint' ? null : c })
                    }
                    className={cn(
                      'flex h-9 items-center gap-2 rounded-control border px-2.5 text-left text-dense outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line disabled:opacity-60',
                      checked
                        ? 'border-accent-line/60 bg-surface-3 text-ink'
                        : 'border-line bg-surface-1 text-ink-2 hover:bg-surface-3',
                    )}
                  >
                    <span className={cn('size-3 shrink-0 rounded-sm', SWATCH[c])} aria-hidden />
                    <span className="min-w-0 truncate">{colorName(c)}</span>
                    {checked ? <Check className="ml-auto size-3.5 shrink-0 text-ink" aria-hidden /> : null}
                  </button>
                )
              })}
            </div>
          </fieldset>
        )}
        {readOnly ? null : (
          <p className="text-label text-ink-3">
            {tr(
              'Seret titik way point di peta untuk menggeser. Ruas yang menempel dan rute ikut dihitung ulang.',
            )}
          </p>
        )}
      </div>
    </div>
  )
}

'use client'

import type { ActiveBasemap, BasemapStatus } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Eye,
  EyeOff,
  ImageUp,
  Loader2,
  type LucideIcon,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useBasemaps } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { uploadInParts } from '@/lib/upload'
import { cn } from '@/lib/utils'
import { notify } from './notify'

type Bounds = [number, number, number, number]

/** Status selalu ikon + label + warna. `uploading` = potongan belum lengkap (upload putus atau masih jalan). */
const STATUS: Record<BasemapStatus, { icon: LucideIcon; cls: string; spin?: boolean }> = {
  uploading: { icon: CircleDashed, cls: 'text-st-delay' },
  queued: { icon: Clock, cls: 'text-ink-3' },
  processing: { icon: Loader2, cls: 'text-info', spin: true },
  ready: { icon: CircleCheck, cls: 'text-st-operating' },
  failed: { icon: CircleAlert, cls: 'text-st-breakdown' },
}
const STATUS_LABEL: Record<BasemapStatus, string> = localized({
  uploading: 'Upload belum selesai',
  queued: 'Menunggu',
  processing: 'Diproses',
  ready: 'Siap',
  failed: 'Gagal',
})

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** Site Editor > Peta, kolom kiri: upload GeoPDF/GeoTIFF per potongan, daftar versi, pakai/kembali/hapus. */
export function BasemapPanel({
  onView,
  preview,
  onPreview,
}: {
  onView: (b: Bounds) => void
  /** peta yang sedang dilihat di peta editor (bukan peta aktif) */
  preview: ActiveBasemap | null
  onPreview: (b: ActiveBasemap | null) => void
}) {
  const qc = useQueryClient()
  const list = useBasemaps()
  // peta yang dilihat dihapus/gagal: tutup pratinjaunya
  useEffect(() => {
    if (preview && list.data && !list.data.some((b) => b.id === preview.id && b.status === 'ready'))
      onPreview(null)
  }, [preview, list.data, onPreview])
  const [name, setName] = useState('')
  const [pct, setPct] = useState<number | null>(null)
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['site-basemaps'] }),
      qc.invalidateQueries({ queryKey: ['site-map'] }),
    ])

  // panel ditutup (pindah tab/halaman) = upload dibatalkan
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const upload = useMutation({
    mutationFn: (file: File) => {
      setPct(0)
      abort.current = new AbortController()
      return uploadInParts(file, { name: name.trim(), onProgress: setPct, signal: abort.current.signal })
    },
    onSuccess: () => {
      notify.success(tr('Peta terkirim, sedang diproses'))
      setName('')
      void refresh()
    },
    onError: (e) => {
      // baris setengah jadi (Upload belum selesai) ikut tampil di daftar
      void refresh()
      if (!abort.current?.signal.aborted) notify.error(errMsg(e, tr('Gagal mengunggah peta')))
    },
    onSettled: () => setPct(null),
  })

  const activate = useMutation({
    mutationFn: (id: string) => api(`/api/site/basemaps/${id}/activate`, { method: 'POST' }),
    onSuccess: () => void refresh(),
    onError: (e) => notify.error(errMsg(e, tr('Gagal memakai peta'))),
  })
  const deactivate = useMutation({
    mutationFn: (id: string) => api(`/api/site/basemaps/${id}/deactivate`, { method: 'POST' }),
    onSuccess: () => void refresh(),
    onError: (e) => notify.error(errMsg(e, tr('Gagal kembali ke peta bawaan'))),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/basemaps/${id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
    onError: (e) => notify.error(errMsg(e, tr('Gagal menghapus peta'))),
  })

  const active = list.data?.find((b) => b.isActive)
  const busy = upload.isPending
  const canPick = name.trim() !== '' && !busy

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 border-b border-line-subtle p-3">
        <h2 className="text-section font-semibold text-ink">{tr('Peta dasar')}</h2>
        <p className="text-label text-ink-3">
          {tr('Lihat = cek dulu di peta ini saja. Pakai = ganti peta untuk semua layar, termasuk tablet.')}
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="basemap-name" required className="text-label">
            {tr('Nama peta')}
          </Label>
          <Input
            id="basemap-name"
            placeholder={tr('Contoh: Foto udara Desember')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            aria-required
            disabled={busy}
            className="h-9"
          />
        </div>
        <label
          aria-disabled={!canPick}
          className={cn(
            'inline-flex h-8 items-center justify-center gap-1.5 rounded-control bg-accent px-2.5 text-dense font-medium text-accent-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-line',
            canPick ? 'cursor-pointer hover:bg-accent/90' : 'cursor-not-allowed opacity-50',
          )}
        >
          <ImageUp className="size-4" aria-hidden />
          {tr('Upload peta (PDF/GeoTIFF)')}
          <input
            type="file"
            accept=".pdf,.tif,.tiff"
            className="sr-only"
            disabled={!canPick}
            onChange={(ev) => {
              const f = ev.target.files?.[0]
              ev.target.value = ''
              if (f) upload.mutate(f)
            }}
          />
        </label>
        {pct !== null ? (
          <div role="status" className="flex flex-col gap-1">
            <span className="text-label text-ink-2 tabular-nums">{tr('Mengunggah {0}%', pct)}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <span className="block h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
            </span>
          </div>
        ) : (
          <p className="text-label text-ink-3">
            {tr('Isi nama dulu, lalu pilih file GeoPDF atau GeoTIFF (maks 1 GB).')}{' '}
            {tr(
              'Peta drone resolusi tinggi lebih baik GeoTIFF, PDF besar lebih lama atau bisa terlalu berat diproses.',
            )}
          </p>
        )}
        {active ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={deactivate.isPending}
            onClick={() => deactivate.mutate(active.id)}
          >
            <RotateCcw />
            {tr('Kembali ke peta bawaan')}
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isPending ? (
          <div className="p-3">
            <LoadingRows rows={4} />
          </div>
        ) : failed(list) ? (
          <div className="p-3">
            <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
          </div>
        ) : list.data.length === 0 ? (
          <div className="p-3">
            <EmptyState
              title={tr('Belum ada peta upload')}
              description={tr('Peta bawaan dipakai sampai ada peta upload yang dipakai.')}
            />
          </div>
        ) : (
          <ul aria-label={tr('Daftar peta dasar')}>
            {list.data.map((b) => {
              const st = STATUS[b.status]
              const Icon = st.icon
              return (
                <li key={b.id} className="flex flex-col gap-1 border-b border-line-subtle px-3 py-2">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-dense text-ink">{b.name}</span>
                    {preview?.id === b.id ? (
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-info/50 bg-info/10 px-1.5 text-label font-medium text-info">
                        <Eye className="size-3" aria-hidden />
                        {tr('Dilihat')}
                      </span>
                    ) : null}
                    {b.isActive ? (
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-st-operating/50 bg-st-operating/10 px-1.5 text-label font-medium text-st-operating">
                        <CircleCheck className="size-3" aria-hidden />
                        {tr('Aktif')}
                      </span>
                    ) : null}
                  </span>
                  <span className={cn('flex items-center gap-1 text-label', st.cls)}>
                    <Icon className={cn('size-3.5', st.spin && 'animate-spin')} aria-hidden />
                    {STATUS_LABEL[b.status]}
                    <span className="min-w-0 truncate text-ink-3">{b.sourceName}</span>
                  </span>
                  {b.status === 'queued' || b.status === 'processing' ? (
                    <p className="text-label text-ink-3">
                      {tr('Biasanya 1 sampai 10 menit, tergantung ukuran. Halaman boleh ditutup.')}
                    </p>
                  ) : null}
                  {b.errorMessage ? <p className="text-label text-ink-2">{b.errorMessage}</p> : null}
                  {b.outsideSite && b.status === 'ready' ? (
                    <p className="text-label text-st-delay">{tr('Di luar area site sekarang')}</p>
                  ) : null}
                  <span className="flex gap-1.5 pt-0.5">
                    {b.bounds && preview?.id === b.id ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={tr('Tutup pratinjau {0}', b.name)}
                        onClick={() => onPreview(null)}
                      >
                        <EyeOff />
                        {tr('Tutup pratinjau')}
                      </Button>
                    ) : b.bounds ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={tr('Lihat {0}', b.name)}
                        onClick={() => {
                          if (!b.bounds) return
                          // peta siap ditampilkan di peta editor saja; peta lain zoom ke kotaknya
                          if (b.status === 'ready')
                            onPreview({
                              id: b.id,
                              version: new Date(b.processedAt ?? 0).getTime(),
                              bounds: b.bounds,
                              minZoom: b.minZoom ?? 0,
                              maxZoom: b.maxZoom ?? 20,
                            })
                          onView(b.bounds)
                        }}
                      >
                        <Eye />
                        {tr('Lihat')}
                      </Button>
                    ) : null}
                    {b.status === 'ready' && !b.isActive ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="edit"
                        disabled={activate.isPending}
                        aria-label={tr('Pakai {0}', b.name)}
                        onClick={() =>
                          b.outsideSite
                            ? void confirm({
                                title: tr('Pakai peta di luar area site?'),
                                message: tr(
                                  'Peta ini di luar area site sekarang. Unit, jalan, dan geofence tetap di lokasi lama sampai lokasi site dipindah.',
                                ),
                                confirmLabel: tr('Pakai'),
                                onConfirm: () => activate.mutateAsync(b.id),
                              })
                            : activate.mutate(b.id)
                        }
                      >
                        {tr('Pakai')}
                      </Button>
                    ) : null}
                    {b.isActive ? null : (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        aria-label={tr('Hapus {0}', b.name)}
                        onClick={() =>
                          void confirm({
                            title: tr('Hapus peta {0}?', b.name),
                            message: tr(
                              'File peta dan tile-nya dihapus dari server. Tindakan ini tidak bisa dibatalkan.',
                            ),
                            confirmLabel: tr('Hapus peta'),
                            destructive: true,
                            onConfirm: () => remove.mutateAsync(b.id),
                          })
                        }
                      >
                        <Trash2 />
                        {tr('Hapus')}
                      </Button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

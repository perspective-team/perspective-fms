'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Download, FileUp, MinusCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, ErrorState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LabelText } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import type { FleetImportPreview, FleetImportResult, FleetImportRow } from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { useSitePath } from '@/lib/site-router'
import { cn } from '@/lib/utils'

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

function StatusCell({ r }: { r: FleetImportRow }) {
  if (r.status === 'new')
    return (
      <span className="flex items-center gap-1 text-st-operating">
        <CircleCheck className="size-3.5 shrink-0" aria-hidden />
        {tr('Baru')}
      </span>
    )
  if (r.status === 'skip')
    return (
      <span className="flex items-center gap-1 text-ink-3">
        <MinusCircle className="size-3.5 shrink-0" aria-hidden />
        {tr('Sudah ada, dilewati')}
      </span>
    )
  return (
    <span className="flex flex-col gap-0.5 text-st-breakdown">
      {r.errors.map((e) => (
        <span key={e} className="flex items-start gap-1">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {e}
        </span>
      ))}
    </span>
  )
}

/** Import fleet dari Excel: unduh template, pilih file, pratinjau per baris, import baris baru. */
export function FleetImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = useSitePath()
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)

  const preview = useMutation({
    mutationFn: () => {
      const form = new FormData()
      if (file) form.set('file', file)
      return api<FleetImportPreview>('/api/fleets/import/preview', { method: 'POST', body: form })
    },
  })
  const p = preview.data
  const newRows = p?.rows.filter((r) => r.status === 'new') ?? []

  const close = () => {
    setFile(null)
    preview.reset()
    onClose()
  }

  const save = useMutation({
    mutationFn: () =>
      api<FleetImportResult>('/api/fleets/import', {
        method: 'POST',
        json: {
          items: newRows.map((r) => ({
            n: r.n,
            name: r.name,
            loadGeofenceId: r.loadGeofenceId,
            materialCode: r.materialCode,
            dumpGeofenceId: r.dumpGeofenceId,
            truckIds: r.truckIds,
            isActive: r.isActive,
          })),
        },
      }),
    onSuccess: (r) => {
      toast.success(tr('{0} fleet diimport, {1} sudah ada dilewati', r.created.length, r.existing.length))
      for (const s of r.skipped) toast.warning(tr('{0} belum dipindah: {1}', s.unitId, s.reason))
      for (const k of ['fleet-setting', 'dispatch', 'fleets']) void qc.invalidateQueries({ queryKey: [k] })
      close()
    },
    onError: (e) => toast.error(errMsg(e, tr('Import fleet gagal. Coba lagi.'))),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1040px,calc(100%-4rem))]">
        <DialogHeader className="border-b border-line-subtle px-5 py-4">
          <DialogTitle className="text-section">{tr('Import fleet dari Excel')}</DialogTitle>
          <DialogDescription>
            {tr(
              'Unduh template, isi satu baris per fleet, lalu pratinjau. Belum ada yang disimpan sampai Import ditekan.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-end gap-3">
            <Button asChild variant="outline" size="sm">
              <a href={path('/api/fleets/import/template')} download>
                <Download />
                {tr('Unduh template')}
              </a>
            </Button>
            <label className="flex min-w-[260px] flex-1 flex-col gap-1.5 text-label text-ink-2">
              <LabelText required>{tr('File Excel (.xlsx, maks 2 MB)')}</LabelText>
              <span className="flex items-center gap-3">
                <span className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-control border border-line bg-surface-2 px-3 text-ui text-ink hover:bg-surface-3">
                  {tr('Pilih file')}
                </span>
                <span className="min-w-0 truncate text-dense text-ink-2">
                  {file?.name ?? tr('Belum ada file')}
                </span>
              </span>
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                onChange={(ev) => {
                  setFile(ev.target.files?.[0] ?? null)
                  preview.reset()
                }}
              />
            </label>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!file || preview.isPending}
              onClick={() => preview.mutate()}
            >
              <FileUp />
              {preview.isPending ? tr('Membaca file') : tr('Pratinjau')}
            </Button>
          </div>

          {preview.isError ? (
            <ErrorState message={errMsg(preview.error, tr('File Excel gagal dibaca. Coba lagi.'))} />
          ) : !p ? (
            <EmptyState
              title={tr('Belum ada pratinjau')}
              description={tr('Pilih file lalu tekan Pratinjau. Nama fleet yang sudah ada akan dilewati.')}
            />
          ) : (
            <>
              <p className="text-dense text-ink-2 tabular-nums">
                {tr(
                  '{0} baru, {1} sudah ada (dilewati), {2} salah',
                  p.summary.new,
                  p.summary.skip,
                  p.summary.error,
                )}
                {p.summary.error > 0
                  ? tr('. Baris salah tidak diimport: perbaiki di Excel lalu pratinjau ulang.')
                  : ''}
              </p>
              <table className="w-full text-dense">
                <thead>
                  <tr className="text-left text-label text-ink-3">
                    <th className="py-1 pr-2 font-normal">{tr('Baris')}</th>
                    <th className="py-1 pr-2 font-normal">{tr('Nama fleet')}</th>
                    <th className="py-1 pr-2 font-normal">{tr('Front loading')}</th>
                    <th className="py-1 pr-2 font-normal">Material</th>
                    <th className="py-1 pr-2 font-normal">{tr('Dumping point')}</th>
                    <th className="py-1 pr-2 font-normal">{tr('Truk')}</th>
                    <th className="py-1 font-normal">{tr('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.rows.map((r) => (
                    <tr
                      key={r.n}
                      className={cn(
                        'border-t border-line-subtle align-top',
                        r.status === 'skip' && 'text-ink-3',
                      )}
                    >
                      <td className="py-1.5 pr-2 text-ink-2 tabular-nums">{r.n}</td>
                      <td className="py-1.5 pr-2 text-ink">{r.name || '-'}</td>
                      <td className="py-1.5 pr-2">{r.loadGeofenceId ?? '-'}</td>
                      <td className="py-1.5 pr-2">{r.materialCode ?? '-'}</td>
                      <td className="py-1.5 pr-2">{r.dumpName ?? '-'}</td>
                      <td className="py-1.5 pr-2 tabular-nums">
                        {r.truckIds.length ? r.truckIds.join(', ') : '-'}
                      </td>
                      <td className="max-w-[320px] py-1.5">
                        <StatusCell r={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
        <DialogFooter className="border-t border-line-subtle px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {tr('Batal')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={newRows.length === 0 || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? tr('Mengimport') : tr('Import {0} fleet', newRows.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

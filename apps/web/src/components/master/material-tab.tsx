'use client'

import { fmtNumber, materialLocks, unitLabel } from '@fms/domain'
import type { MaterialDto } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Boxes, Lock, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { matchesQuery } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { usageText } from '@/lib/material-text'
import { MATERIAL_BG, MATERIAL_COLOR_NAME, useMaterials } from '@/lib/materials'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { cn } from '@/lib/utils'
import { MaterialDialog } from './material-dialog'

function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return (
    <th className={cn('px-4 py-2 font-medium whitespace-nowrap', right ? 'text-right' : 'text-left')}>
      {children}
    </th>
  )
}

function usedIn(m: MaterialDto): string {
  const u = m.usage
  if (u.fleets + u.geofences + u.cycles + u.targets === 0) return tr('Belum dipakai')
  // cuma dipakai target shift atau ritase lama: jangan tampilkan deretan angka nol
  if (u.fleets + u.geofences + u.cycles30d === 0) {
    const t = usageText(u)
    return t.charAt(0).toUpperCase() + t.slice(1)
  }
  return tr(
    '{0} fleet, {1} geofence, {2} ritase 30 hari',
    fmtNumber(u.fleets),
    fmtNumber(u.geofences),
    fmtNumber(u.cycles30d),
  )
}

/** Tab Material di Master Data: daftar, tambah/ubah lewat dialog, aktif/nonaktif, hapus kalau belum dipakai. */
export function MaterialTab({ search = '' }: { search?: string }) {
  const readOnly = useReadOnly()
  const qc = useQueryClient()
  const q = useMaterials({ fresh: true })
  const [editing, setEditing] = useState<MaterialDto | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<MaterialDto | null>(null)

  const toggle = useMutation({
    mutationFn: (v: { code: string; isActive: boolean }) =>
      api(`/api/materials/${v.code}`, { method: 'PATCH', json: { isActive: v.isActive } }),
    onSuccess: () => {
      toast.success(tr('Material disimpan, langsung dipakai'))
      void qc.invalidateQueries({ queryKey: ['materials'] })
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : tr('Material gagal disimpan. Coba lagi.')),
  })
  const remove = useMutation({
    mutationFn: (m: MaterialDto) => api(`/api/materials/${m.code}`, { method: 'DELETE' }),
    onSuccess: (_, m) => {
      toast.success(tr('Material {0} dihapus', m.name))
      setDeleting(null)
      void qc.invalidateQueries({ queryKey: ['materials'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Material gagal dihapus. Coba lagi.')),
  })

  const openNew = () => {
    setEditing(null)
    setDialogOpen(true)
  }
  const d = q.data

  return (
    <section className="flex flex-col gap-4" aria-labelledby="material-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="material-title" className="text-section font-semibold text-ink">
            Material
          </h2>
          <p className="max-w-prose text-ui text-ink-2">
            {tr(
              'Material yang diangkut. Satuan dan jenis terkunci begitu material punya ritase atau target.',
            )}
          </p>
        </div>
        {readOnly ? null : (
          <Button onClick={openNew} disabled={!d}>
            <Plus aria-hidden />
            {tr('Tambah material')}
          </Button>
        )}
      </div>

      {q.isPending ? (
        <LoadingRows rows={4} />
      ) : failed(q) || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Daftar material gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : d.materials.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={tr('Belum ada material')}
          description={tr(
            'Tambahkan material pertama supaya ritase, target, dan laporan punya satuan yang benar.',
          )}
          action={
            readOnly ? undefined : (
              <Button size="sm" onClick={openNew}>
                <Plus aria-hidden />
                {tr('Tambah material')}
              </Button>
            )
          }
        />
      ) : (
        <div className="overflow-auto rounded-control border border-line">
          <table className="w-full text-dense">
            <thead className="bg-surface-1 text-label text-ink-2">
              <tr className="border-b border-line">
                <Th right>{tr('Urutan')}</Th>
                <Th>{tr('Kode')}</Th>
                <Th>{tr('Nama')}</Th>
                <Th>{tr('Jenis')}</Th>
                <Th>{tr('Satuan')}</Th>
                <Th right>{tr('Densitas')}</Th>
                <Th>{tr('Warna grafik')}</Th>
                <Th>Status</Th>
                <Th>{tr('Dipakai di')}</Th>
                <Th>
                  <span className="sr-only">{tr('Aksi')}</span>
                </Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {d.materials
                .filter((m) => matchesQuery(search, m.code, m.name))
                .map((m) => {
                  const locks = materialLocks(m.usage)
                  const fleetLocked = m.isActive && m.usage.activeFleetIds.length > 0
                  const busy = toggle.isPending && toggle.variables?.code === m.code
                  const muted = !m.isActive
                  return (
                    <tr key={m.code} className={cn(muted && 'text-ink-3')}>
                      <td className="tabular px-4 py-2 text-right">{m.sort}</td>
                      <td
                        className={cn('tabular px-4 py-2 font-semibold', muted ? 'text-ink-3' : 'text-ink')}
                      >
                        {m.code}
                      </td>
                      <td className={cn('px-4 py-2', muted ? 'text-ink-3' : 'text-ink')}>{m.name}</td>
                      <td className={cn('px-4 py-2', !muted && 'text-ink-2')}>
                        {m.kind === 'waste' ? 'Waste' : 'Product'}
                      </td>
                      <td className={cn('px-4 py-2', !muted && 'text-ink-2')}>{unitLabel(m.unit)}</td>
                      <td
                        className={cn(
                          'tabular px-4 py-2 text-right whitespace-nowrap',
                          !muted && 'text-ink-2',
                        )}
                      >
                        {m.densityTPerBcm != null ? `${fmtNumber(m.densityTPerBcm, 2)} t/BCM` : '-'}
                      </td>
                      <td className={cn('px-4 py-2', !muted && 'text-ink-2')}>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <span
                            className={cn('size-3 shrink-0 rounded-sm', MATERIAL_BG[m.color])}
                            aria-hidden
                          />
                          {MATERIAL_COLOR_NAME[m.color]}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <Switch
                            checked={m.isActive}
                            disabled={readOnly || busy || fleetLocked}
                            aria-label={tr('Aktifkan {0}', m.name)}
                            aria-describedby={fleetLocked ? `lock-fleet-${m.code}` : undefined}
                            onCheckedChange={(v) => toggle.mutate({ code: m.code, isActive: v })}
                          />
                          <span className={cn(!muted && 'text-ink-2')}>
                            {m.isActive ? tr('Aktif') : tr('Nonaktif')}
                          </span>
                        </div>
                        {fleetLocked ? (
                          <p id={`lock-fleet-${m.code}`} className="mt-1 flex items-center gap-1 text-ink-3">
                            <Lock className="size-3.5 shrink-0" aria-hidden />
                            {tr('Dipakai fleet aktif {0}', m.usage.activeFleetIds.join(', '))}
                          </p>
                        ) : null}
                      </td>
                      <td className={cn('tabular px-4 py-2', !muted && 'text-ink-2')}>{usedIn(m)}</td>
                      <td className="px-4 py-2">
                        {readOnly ? null : (
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="edit"
                              size="sm"
                              onClick={() => {
                                setEditing(m)
                                setDialogOpen(true)
                              }}
                            >
                              <Pencil aria-hidden />
                              {tr('Ubah')}
                            </Button>
                            {locks.deletable ? (
                              <Button variant="danger" size="sm" onClick={() => setDeleting(m)}>
                                <Trash2 aria-hidden />
                                {tr('Hapus')}
                              </Button>
                            ) : (
                              <span className="flex max-w-[220px] items-start gap-1 text-ink-3">
                                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                                {tr('Dipakai di {0}. Nonaktifkan saja.', usageText(m.usage))}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      )}

      {d ? (
        <MaterialDialog
          open={dialogOpen}
          material={editing}
          materials={d.materials}
          truckModels={d.truckModels}
          onOpenChange={setDialogOpen}
        />
      ) : null}

      <Dialog open={!!deleting} onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}>
        <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="text-section font-semibold text-ink">
              {tr('Hapus {0}?', deleting?.name ?? '')}
            </DialogTitle>
            <DialogDescription className="text-ui text-ink-2">
              {tr(
                'Material ini belum pernah dipakai, jadi aman dihapus. Tindakan ini tidak bisa dibatalkan.',
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={remove.isPending} onClick={() => setDeleting(null)}>
              {tr('Batal')}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting)}
            >
              {remove.isPending ? tr('Menghapus') : tr('Hapus material')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

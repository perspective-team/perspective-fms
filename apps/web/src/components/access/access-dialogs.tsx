'use client'

import { fmtDateTime } from '@fms/domain'
import type { AccessHistoryItem, RoleChange } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { changeText, historyLines } from '@/lib/access-text'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'

export function SaveDialog({
  open,
  changes,
  pending,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  changes: (RoleChange & { homeAuto: boolean })[]
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-section font-semibold text-ink">
            {tr('Simpan perubahan hak akses?')}
          </DialogTitle>
          <DialogDescription className="text-ui text-ink-2">
            {tr('Perubahan langsung berlaku untuk semua pengguna yang sedang masuk.')}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line bg-surface-1">
          {changes.map((c) => (
            <li key={c.roleId} className="px-3 py-2 text-ui text-ink">
              {changeText(c)}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
            {tr('Batal')}
          </Button>
          <Button disabled={pending} onClick={onConfirm}>
            {pending ? tr('Menyimpan') : tr('Simpan perubahan')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DiscardDialog({
  open,
  count,
  onStay,
  onLeave,
}: {
  open: boolean
  count: number
  onStay: () => void
  onLeave: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onStay()}>
      <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-section font-semibold text-ink">{tr('Buang perubahan?')}</DialogTitle>
          <DialogDescription className="text-ui text-ink-2">
            {tr('{0} perubahan belum disimpan akan hilang.', count)}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={onStay}>
            {tr('Tetap di sini')}
          </Button>
          <Button variant="destructive" onClick={onLeave}>
            {tr('Buang perubahan')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HistorySheet({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const q = useQuery({
    queryKey: ['access-history'],
    queryFn: () => api<AccessHistoryItem[]>('/api/access/history'),
    enabled: open,
  })

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-line p-0 sm:max-w-[440px]">
        <SheetHeader className="gap-1 border-b border-line p-5">
          <SheetTitle className="text-section font-semibold text-ink">{tr('Riwayat hak akses')}</SheetTitle>
          <SheetDescription className="text-dense text-ink-2">
            {tr('20 perubahan terakhir, terbaru di atas.')}
          </SheetDescription>
        </SheetHeader>
        <div className="p-5">
          {q.isPending ? (
            <LoadingRows rows={4} />
          ) : failed(q) ? (
            <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          ) : q.data.length === 0 ? (
            <EmptyState
              icon={History}
              title={tr('Belum ada perubahan hak akses.')}
              description={tr('Perubahan dari layar ini akan tercatat di sini.')}
            />
          ) : (
            <ol className="flex flex-col gap-3">
              {q.data.map((h) => (
                <li key={h.id} className="rounded-control border border-line bg-surface-1 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="tabular-nums text-dense font-medium text-ink">{fmtDateTime(h.at)}</span>
                    <span className="text-label text-ink-2">
                      {tr('oleh {0}', h.by ?? tr('pengguna lain'))}
                    </span>
                  </div>
                  <ul className="mt-2 flex flex-col gap-1">
                    {historyLines(h).map((line) => (
                      <li key={line} className="text-dense text-ink-2">
                        {line}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

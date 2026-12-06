'use client'

import type { UnitAssignKind } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useUnits } from '@/lib/live/store'
import { pendingAssignText } from '@/lib/orders'
import { type UnitAssign, useUnitAssign } from '@/lib/queries'
import { cn } from '@/lib/utils'

const KIND_LABEL: Record<UnitAssignKind, string> = localized({
  next_dump: 'Next to dump',
  next_load: 'Next to load',
  load_now: 'Loading langsung',
  dump_now: 'Dumping langsung',
})

const KIND_HINT: Record<UnitAssignKind, string> = localized({
  next_dump: 'Muatan berikutnya dibuang di sini, sesudah itu kembali ke titik buang fleet.',
  next_load: 'Pindah front loading setelah dumping berikutnya.',
  load_now: 'Langsung menuju front loading baru. Hanya untuk unit kosong.',
  dump_now: 'Muatan sekarang langsung dibuang di sini. Hanya untuk unit bermuatan.',
})

const KINDS: UnitAssignKind[] = ['next_dump', 'next_load', 'load_now', 'dump_now']
const isDump = (k: UnitAssignKind) => k === 'next_dump' || k === 'dump_now'

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

/** Baris "Menunggu ..." + Batalkan untuk Next to dump/load yang belum berlaku. */
export function PendingAssignLine({
  pending,
  canCancel,
  className,
}: {
  pending: NonNullable<NonNullable<UnitAssign['assignment']>['pending']>
  canCancel: boolean
  className?: string
}) {
  const qc = useQueryClient()
  const cancel = useMutation({
    mutationFn: () => api(`/api/dispatch/orders/${pending.id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast.success(tr('Penugasan dibatalkan'))
      void qc.invalidateQueries({ queryKey: ['unit-assign'] })
    },
    onError: (e) => toast.error(errText(e, tr('Penugasan belum dibatalkan. Coba lagi.'))),
  })
  return (
    <div className={cn('flex items-center gap-2 text-dense text-accent-text', className)}>
      <Clock className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{pendingAssignText(pending)}</span>
      {canCancel ? (
        <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          {tr('Batalkan|penugasan')}
        </Button>
      ) : null}
    </div>
  )
}

/** Dialog "Penugasan baru" dari detail unit (dump truck). */
export function AssignDialog({
  unitId,
  open,
  onOpenChange,
}: {
  unitId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const q = useUnitAssign(open ? unitId : null)
  const loaded = useUnits((s) => s.units[unitId]?.ld ?? false)
  const [kind, setKind] = useState<UnitAssignKind>('next_dump')
  const [pick, setPick] = useState('')
  const [note, setNote] = useState('')
  const a = q.data?.assignment
  const fleetTruck = a?.kind === 'fleet'
  const dumps = (q.data?.dumps ?? []).filter((d) => d.id !== a?.dump?.id)
  const fleets = (q.data?.fleets ?? []).filter((f) => f.id !== a?.fleetId)
  const blocked = (k: UnitAssignKind) =>
    (k === 'load_now' && loaded) || (k === 'dump_now' && !loaded) || (isDump(k) && !fleetTruck)

  const qc = useQueryClient()
  const send = useMutation({
    mutationFn: () =>
      api('/api/dispatch/orders', {
        method: 'POST',
        json: {
          unitId,
          kind,
          ...(isDump(kind) ? { dumpGeofenceId: pick } : { fleetId: pick }),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(tr('Penugasan terkirim ke {0}', unitId))
      void qc.invalidateQueries({ queryKey: ['unit-assign'] })
      onOpenChange(false)
      setPick('')
      setNote('')
    },
    onError: (e) =>
      toast.error(errText(e, tr('Penugasan belum terkirim. Coba lagi saat indikator Live hijau.'))),
  })

  const submit = async () => {
    if (a?.pending) {
      const ok = await confirm({
        title: tr('Ganti penugasan yang menunggu?'),
        message: tr('{0}. Penugasan itu dibatalkan dan diganti yang baru.', pendingAssignText(a.pending)),
        confirmLabel: tr('Ganti'),
      })
      if (!ok) return
    }
    send.mutate()
  }

  const options = isDump(kind)
    ? dumps.map((d) => ({ id: d.id, label: d.name }))
    : fleets.map((f) => ({ id: f.id, label: `${f.loaderUnitId}, ${f.name}, ${f.materialName}` }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>{tr('Penugasan baru {0}', unitId)}</DialogTitle>
          <DialogDescription>
            {a
              ? tr('Sekarang: loading {0}, dumping {1}', a.loader?.unitId ?? '-', a.dump?.name ?? '-')
              : null}
          </DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <p className="flex items-center gap-2 text-dense text-ink-2">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {tr('Memuat penugasan')}
          </p>
        ) : q.isError ? (
          <div className="flex items-center justify-between gap-3 text-dense text-sev-serious">
            <span>{errText(q.error, tr('Penugasan belum bisa dimuat.'))}</span>
            <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
              {tr('Coba lagi')}
            </Button>
          </div>
        ) : (
          <div className="grid gap-3">
            {a?.pending ? <PendingAssignLine pending={a.pending} canCancel={false} /> : null}
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="sr-only">{tr('Jenis penugasan')}</legend>
              {KINDS.map((k) => (
                <label
                  key={k}
                  className={cn(
                    'flex cursor-pointer flex-col gap-0.5 rounded-control border border-line bg-surface-1 p-2.5',
                    kind === k && 'border-accent-line',
                    blocked(k) && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <span className="flex items-center gap-2 text-ui font-medium text-ink">
                    <input
                      type="radio"
                      name="assign-kind"
                      value={k}
                      checked={kind === k}
                      disabled={blocked(k)}
                      onChange={() => {
                        setKind(k)
                        setPick('')
                      }}
                    />
                    {KIND_LABEL[k]}
                  </span>
                  <span className="text-label text-ink-2">{KIND_HINT[k]}</span>
                </label>
              ))}
            </fieldset>
            {options.length === 0 ? (
              <p className="text-dense text-ink-2">
                {isDump(kind)
                  ? tr('Belum ada area dumping aktif lain yang tersambung jalan.')
                  : tr('Belum ada fleet aktif lain. Aktifkan fleet di papan Dispatch.')}
              </p>
            ) : (
              <Select value={pick} onValueChange={setPick}>
                <SelectTrigger
                  aria-label={isDump(kind) ? tr('Area dumping') : tr('Front loading')}
                  className="w-full rounded-control bg-surface-1 text-ui text-ink [&>span]:truncate"
                >
                  <SelectValue
                    placeholder={isDump(kind) ? tr('Pilih area dumping') : tr('Pilih front loading')}
                  />
                </SelectTrigger>
                <SelectContent className="border-line">
                  {options.map((o) => (
                    <SelectItem key={o.id} value={o.id} className="text-ui">
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <label className="grid gap-1 text-dense text-ink-2">
              {tr('Catatan (opsional)')}
              <textarea
                value={note}
                maxLength={300}
                rows={2}
                onChange={(e) => setNote(e.target.value)}
                className="rounded-control border border-line bg-surface-1 px-2 py-2 text-ui text-ink"
              />
            </label>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tr('Batal')}
          </Button>
          <Button disabled={!pick || blocked(kind) || send.isPending} onClick={() => void submit()}>
            {tr('Kirim penugasan')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

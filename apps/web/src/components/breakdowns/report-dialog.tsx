'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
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
import { SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useUnitsField } from '@/lib/live/store'
import { useBreakdownBoard } from './use-breakdown-board'

export function ReportDialog({
  open,
  onOpenChange,
  unitId: fixed,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  /** unit sudah pasti (dari panel unit), tidak bisa diganti */
  unitId?: string
}) {
  const categories = useBreakdownBoard(open).data?.categories ?? []
  const qc = useQueryClient()
  const units = useUnitsField('st')
  const [unitId, setUnitId] = useState(fixed ?? '')
  const [cat, setCat] = useState('B01')
  const [note, setNote] = useState('')
  const create = useMutation({
    mutationFn: () =>
      api('/api/breakdowns', {
        method: 'POST',
        json: { unitId, categoryCode: cat, note: note || undefined },
      }),
    onSuccess: () => {
      toast.success(tr('Breakdown {0} dicatat', unitId))
      void qc.invalidateQueries({ queryKey: ['breakdowns'] })
      onOpenChange(false)
      setNote('')
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal mencatat breakdown')),
  })
  const ids = Object.keys(units).sort()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>{tr('Lapor breakdown')}</DialogTitle>
          <DialogDescription>
            {tr('Dipakai kalau operator melapor lewat radio. Lokasi diambil dari GPS unit.')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1 text-dense text-ink-2">
            <LabelText required>Unit</LabelText>
            <SearchSelect
              aria-label="Unit"
              aria-required
              value={unitId}
              disabled={fixed != null}
              onChange={setUnitId}
              placeholder={tr('Pilih unit')}
              className="bg-surface-1"
              options={ids.map((id) => ({ value: id, label: id }))}
            />
          </div>
          <div className="grid gap-1 text-dense text-ink-2">
            <LabelText required>{tr('Kategori')}</LabelText>
            <SearchSelect
              aria-label={tr('Kategori')}
              aria-required
              value={cat}
              onChange={setCat}
              className="bg-surface-1"
              options={categories.map((c) => ({ value: c.code, label: c.name }))}
            />
          </div>
          <label className="grid gap-1 text-dense text-ink-2">
            {tr('Catatan')}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr('Contoh: ban kanan belakang bocor')}
              maxLength={500}
              className="h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
            />
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tr('Batal')}
          </Button>
          <Button disabled={!unitId || create.isPending} onClick={() => create.mutate()}>
            {tr('Catat breakdown')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

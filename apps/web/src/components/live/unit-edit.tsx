'use client'

import { fmtHmInput, fmtNumber, parseHm, shiftByDate } from '@fms/domain'
import type { ShiftCode, UnitStatus } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { ReportDialog } from '@/components/breakdowns/report-dialog'
import {
  type EditStatus,
  FuelDialog,
  needsReasonCode,
  StatusFields,
} from '@/components/cutover/correction-dialogs'
import { Field, NumberInput, ReasonDialog } from '@/components/cutover/reason-dialog'
import { TripsTable } from '@/components/cutover/trips-table'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SearchSelect } from '@/components/ui/search-select'
import { AssignDialog } from '@/components/units/unit-assign'
import { ApiError, api } from '@/lib/api'
import type { ShiftRange, Trip } from '@/lib/cutover'
import { tr } from '@/lib/i18n'
import { type UnitStats, useOperators } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { STATUS_LABEL } from '@/lib/status'

/** Yang bisa diubah dari panel unit Site Monitor. */
export type EditKind = 'status' | 'operator' | 'next_load' | 'next_dump' | 'trips' | 'fuel' | 'hm'
/** Hak ubah pengguna ini: `dispatch` = status, operator, penugasan. `cutover` = angka shift. `maintenance` = papan Breakdown. */
export type EditAccess = { dispatch: boolean; cutover: boolean; maintenance: boolean }

export function EditButton({
  label,
  onClick,
  className,
}: {
  label: string
  onClick: () => void
  className?: string
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={className}
    >
      <Pencil className="size-3.5" aria-hidden />
    </Button>
  )
}

export function shiftOfStats(s: Pick<UnitStats, 'shiftDate' | 'shiftCode'>): ShiftRange {
  const code = s.shiftCode as ShiftCode
  const x = shiftByDate(s.shiftDate, code)
  return { shiftDate: s.shiftDate, shiftCode: code, start: x.start.toISOString(), end: x.end.toISOString() }
}

type Props = { unitId: string; onClose: () => void }

function StatusDialog({ unitId, current, onClose }: Props & { current: UnitStatus }) {
  const [status, setStatus] = useState<EditStatus | ''>('')
  const [reasonCode, setReasonCode] = useState('')
  if (status === 'breakdown')
    return <ReportDialog open unitId={unitId} onOpenChange={(o) => !o && onClose()} />
  const coded = needsReasonCode(status)
  return (
    <ReasonDialog
      title={tr('Ubah status {0}', unitId)}
      description={tr(
        'Sekarang {0}. Langsung berlaku dan operator diberi tahu di tablet.',
        STATUS_LABEL[current],
      )}
      submitLabel={tr('Ubah status')}
      valid={status !== '' && (!coded || reasonCode !== '')}
      // standby dan delay sudah punya alasan dari daftar
      reasonLabel={coded ? tr('Catatan (opsional)') : undefined}
      onClose={onClose}
      onSubmit={async (note) => {
        await api(`/api/units/${unitId}/status`, {
          method: 'POST',
          json: coded ? { status, reasonCode, ...(note ? { note } : {}) } : { status, note },
        })
        return tr('Status {0} diubah', unitId)
      }}
    >
      <StatusFields
        status={status}
        onStatus={setStatus}
        reasonCode={reasonCode}
        onReason={setReasonCode}
        statuses={(['operating', 'standby', 'delay', 'breakdown'] as const).filter(
          (s) => s !== 'operating' || current !== 'operating',
        )}
      />
    </ReasonDialog>
  )
}

function OperatorDialog({ unitId, currentId, onClose }: Props & { currentId: string | null }) {
  const qc = useQueryClient()
  const operators = useOperators()
  const [operatorId, setOperatorId] = useState('')
  const list = operators.data ?? []
  const current = list.find((o) => o.id === currentId)?.name
  return (
    <ReasonDialog
      title={tr('Ganti operator {0}', unitId)}
      description={[
        current ? tr('Sekarang {0}.', current) : tr('Belum ada operator yang login.'),
        tr('Di unit bertablet, operator baru tetap masuk dengan PIN dan mengisi P2H sebelum unit jalan.'),
      ].join(' ')}
      submitLabel={tr('Ganti operator')}
      valid={operatorId !== ''}
      onClose={onClose}
      onSubmit={async (reason) => {
        const r = await api<{ waitingLogin: boolean }>(`/api/units/${unitId}/operator`, {
          method: 'POST',
          json: { operatorId, reason },
        })
        void qc.invalidateQueries({ queryKey: ['unit-stats'] })
        const name = list.find((o) => o.id === operatorId)?.name ?? operatorId
        return r.waitingLogin
          ? tr('{0} dipilih, menunggu login di tablet', name)
          : tr('Operator {0} sekarang {1}', unitId, name)
      }}
    >
      <Field label={tr('Operator baru')} required>
        <SearchSelect
          aria-label={tr('Operator baru')}
          className="bg-surface-1"
          value={operatorId}
          onChange={setOperatorId}
          placeholder={tr('Pilih operator')}
          options={list.filter((o) => o.id !== currentId).map((o) => ({ value: o.id, label: o.name }))}
        />
      </Field>
    </ReasonDialog>
  )
}

function HmDialog({ unitId, hm, onClose }: Props & { hm: number }) {
  const [text, setText] = useState(fmtHmInput(hm))
  // nilai waktu dialog dibuka: HM live terus naik, isian tidak ikut bergerak
  const [before] = useState(Math.round(hm * 10) / 10)
  const value = parseHm(text)
  return (
    <ReasonDialog
      title={tr('Ubah HM {0}', unitId)}
      description={tr(
        'HM dari alat {0}. Selisihnya dipakai terus untuk data berikutnya.',
        fmtNumber(before, 1),
      )}
      submitLabel={tr('Simpan')}
      valid={value != null && value !== before}
      onClose={onClose}
      onSubmit={async (reason) => {
        await api(`/api/units/${unitId}/hm`, { method: 'POST', json: { hm: value, reason } })
        return tr('HM {0} diubah', unitId)
      }}
    >
      <Field label={tr('HM sekarang')} required hint={tr('Desimal pakai koma')}>
        <NumberInput label={tr('HM sekarang')} value={text} onChange={setText} />
      </Field>
    </ReasonDialog>
  )
}

function TripsDialog({ unitId, shift, onClose }: Props & { shift: ShiftRange }) {
  const q = useQuery({
    queryKey: ['cutover', 'trips', shift.shiftDate, shift.shiftCode, unitId],
    queryFn: () =>
      api<Trip[]>(
        `/api/cutover/trips?shiftDate=${shift.shiftDate}&shiftCode=${shift.shiftCode}&unitId=${unitId}`,
      ),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{tr('Ritase dan payload {0}', unitId)}</DialogTitle>
          <DialogDescription>
            {tr('Ritase shift ini. Perubahan langsung masuk ke hitungan produksi.')}
          </DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <LoadingRows rows={5} />
        ) : failed(q) ? (
          <ErrorState
            title={tr('Ritase belum bisa dimuat')}
            message={q.error instanceof ApiError ? q.error.message : tr('Coba lagi sebentar.')}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <TripsTable shift={shift} trips={q.data} unitId={unitId} canEdit />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Dialog yang sedang terbuka di panel unit. */
export function UnitEditDialog({
  kind,
  unitId,
  onClose,
  stats,
  status,
  operatorId,
  hm,
}: Props & {
  kind: EditKind
  stats: UnitStats | undefined
  status: UnitStatus
  operatorId: string | null
  hm: number | null
}) {
  if (kind === 'status') return <StatusDialog {...{ unitId, onClose }} current={status} />
  if (kind === 'operator') return <OperatorDialog {...{ unitId, onClose }} currentId={operatorId} />
  if (kind === 'next_load' || kind === 'next_dump')
    return <AssignDialog unitId={unitId} open onOpenChange={(o) => !o && onClose()} initialKind={kind} />
  if (kind === 'hm') return hm == null ? null : <HmDialog {...{ unitId, onClose, hm }} />
  if (!stats) return null
  const shift = shiftOfStats(stats)
  if (kind === 'fuel') return <FuelDialog {...{ unitId, onClose, shift }} liters={stats.fuelUsedL} />
  return <TripsDialog {...{ unitId, onClose, shift }} />
}

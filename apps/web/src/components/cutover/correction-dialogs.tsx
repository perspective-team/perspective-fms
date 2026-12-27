'use client'

import { fmtHmInput, fmtQty, fmtTime, parseHm, unitLabel } from '@fms/domain'
import { isHauler, type MaterialUnit, type UnitStatus } from '@fms/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { TimeField } from '@/components/shifts/time-field'
import { SearchSelect } from '@/components/ui/search-select'
import { api } from '@/lib/api'
import {
  type CutoverSession,
  clockOf,
  type ShiftRange,
  type StateInterval,
  type Trip,
  timeInShift,
} from '@/lib/cutover'
import { tr } from '@/lib/i18n'
import { useMaterials } from '@/lib/materials'
import { useDelayCodes, useGeofences, useOperators, useUnitsMaster } from '@/lib/queries'
import { STATUS_LABEL } from '@/lib/status'
import type { Correction } from '@/server/modules/cutover/cutover.schema'
import { Field, NumberInput, ReasonDialog } from './reason-dialog'

// Omit biasa meratakan union, padahal tiap `type` punya isian sendiri
type Body = Correction extends infer C
  ? C extends Correction
    ? Omit<C, 'shiftDate' | 'shiftCode' | 'reason'>
    : never
  : never

/** Kirim satu koreksi lalu segarkan data shift dan angka live. */
export function useCorrect(shift: Pick<ShiftRange, 'shiftDate' | 'shiftCode'>) {
  const qc = useQueryClient()
  return async (body: Body, reason: string) => {
    const { shiftDate, shiftCode } = shift
    await api('/api/cutover/corrections', { method: 'POST', json: { ...body, shiftDate, shiftCode, reason } })
    await Promise.all([['cutover'], ['unit-stats']].map((queryKey) => qc.invalidateQueries({ queryKey })))
  }
}

type Props = { shift: ShiftRange; onClose: () => void }

/** Ubah satu ritase, atau tambah ritase yang tidak tercatat (`trip` kosong). `like` = contoh isian awal. */
export function TripDialog({
  shift,
  trip,
  unitId: fixedUnit,
  like,
  onClose,
}: Props & { trip?: Trip; unitId?: string; like?: Trip }) {
  const correct = useCorrect(shift)
  const from = trip ?? like
  const [unitId, setUnitId] = useState(trip?.unitId ?? fixedUnit ?? '')
  const [clock, setClock] = useState('')
  const [operatorId, setOperatorId] = useState(from?.operatorId ?? '')
  const [materialCode, setMaterial] = useState(from?.materialCode ?? '')
  const [payload, setPayload] = useState(from ? fmtHmInput(from.payload) : '')
  const [load, setLoad] = useState(from?.loadGeofenceId ?? '')
  const [dump, setDump] = useState(from?.dumpGeofenceId ?? '')
  const units = useUnitsMaster()
  const operators = useOperators()
  const materials = useMaterials()
  const areas = (useGeofences().data?.features ?? []).map(
    (f) => f.properties as { id: string; name: string; type: string; isActive: boolean },
  )
  const area = (type: string, current: string) =>
    areas
      .filter((a) => a.type === type && (a.isActive || a.id === current))
      .map((a) => ({ value: a.id, label: a.name }))
  const material = materials.data?.materials.find((m) => m.code === materialCode)
  // payload alat punya 2 desimal, isian cuma 1: yang tidak disentuh dikirim utuh
  const value = from && payload === fmtHmInput(from.payload) ? from.payload : parseHm(payload)
  const at = timeInShift(shift, clock)
  const valid =
    value != null &&
    value > 0 &&
    materialCode !== '' &&
    (trip != null || (unitId !== '' && at != null && operatorId !== '' && load !== '' && dump !== ''))

  return (
    <ReasonDialog
      title={trip ? tr('Ubah ritase {0} jam {1}', trip.unitId, fmtTime(trip.dumpEndAt)) : tr('Tambah ritase')}
      description={
        trip
          ? undefined
          : tr('Untuk ritase yang benar terjadi tapi tidak tercatat alat, misalnya saat GPS mati.')
      }
      submitLabel={trip ? tr('Simpan') : tr('Tambah ritase')}
      valid={valid}
      onClose={onClose}
      onSubmit={async (reason) => {
        const fields = {
          operatorId: operatorId || null,
          materialCode,
          payload: value ?? 0,
          loadGeofenceId: load || null,
          dumpGeofenceId: dump || null,
        }
        if (trip) await correct({ type: 'cycle_edit', id: trip.id, ...fields }, reason)
        else
          await correct({ type: 'cycle_add', unitId, dumpEndAt: at?.toISOString() ?? '', ...fields }, reason)
        return trip ? tr('Ritase {0} diubah', unitId) : tr('Ritase {0} ditambah', unitId)
      }}
    >
      {trip ? null : (
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label={tr('Unit')} required>
            <SearchSelect
              aria-label={tr('Unit')}
              className="bg-surface-1"
              value={unitId}
              disabled={fixedUnit != null}
              onChange={setUnitId}
              placeholder={tr('Pilih unit')}
              options={(units.data ?? [])
                .filter((u) => isHauler(u.cls))
                .map((u) => ({ value: u.id, label: u.id }))}
            />
          </Field>
          <TimeField
            id="trip-time"
            label={tr('Jam buang')}
            required
            value={clock}
            onChange={setClock}
            error={clock.length === 5 && !at ? tr('Di luar jam shift ini') : null}
          />
        </div>
      )}
      <Field label={tr('Operator')} required={!trip}>
        <SearchSelect
          aria-label={tr('Operator')}
          className="bg-surface-1"
          value={operatorId}
          onChange={setOperatorId}
          placeholder={tr('Pilih operator')}
          options={(operators.data ?? []).map((o) => ({ value: o.id, label: o.name }))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr('Material')} required>
          <SearchSelect
            aria-label={tr('Material')}
            className="bg-surface-1"
            value={materialCode}
            onChange={setMaterial}
            placeholder={tr('Pilih material')}
            options={(materials.data?.materials ?? [])
              .filter((m) => m.isActive || m.code === materialCode)
              .map((m) => ({ value: m.code, label: m.name }))}
          />
        </Field>
        <Field label="Payload" required>
          <NumberInput
            label="Payload"
            value={payload}
            onChange={setPayload}
            unit={material ? unitLabel(material.unit as MaterialUnit) : undefined}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr('Front loading')} required={!trip}>
          <SearchSelect
            aria-label={tr('Front loading')}
            className="bg-surface-1"
            value={load}
            onChange={setLoad}
            placeholder={tr('Pilih front loading')}
            options={area('loading', load)}
          />
        </Field>
        <Field label={tr('Dumping')} required={!trip}>
          <SearchSelect
            aria-label={tr('Dumping')}
            className="bg-surface-1"
            value={dump}
            onChange={setDump}
            placeholder={tr('Pilih dumping point')}
            options={area('dumping', dump)}
          />
        </Field>
      </div>
    </ReasonDialog>
  )
}

/** Batalkan ritase (tidak dihitung) atau hitung ritase yang perlu dicek. */
export function TripStatusDialog({ shift, trip, onClose }: Props & { trip: Trip }) {
  const correct = useCorrect(shift)
  const accept = trip.status === 'suspect'
  const at = fmtTime(trip.dumpEndAt)
  return (
    <ReasonDialog
      title={
        accept
          ? tr('Hitung ritase {0} jam {1}?', trip.unitId, at)
          : tr('Jangan hitung ritase {0} jam {1}?', trip.unitId, at)
      }
      description={
        accept
          ? tr('Ritase ini masuk ke hitungan produksi.')
          : tr('Ritase ini tidak dihitung lagi, tapi tetap ada di daftar dan bisa dihitung lagi.')
      }
      submitLabel={accept ? tr('Hitung') : tr('Jangan hitung')}
      destructive={!accept}
      onClose={onClose}
      onSubmit={async (reason) => {
        await correct({ type: accept ? 'cycle_accept' : 'cycle_void', id: trip.id }, reason)
        return accept ? tr('Ritase dihitung') : tr('Ritase tidak dihitung lagi')
      }}
    />
  )
}

export function FuelDialog({
  shift,
  unitId,
  liters: current,
  onClose,
}: Props & { unitId: string; liters: number }) {
  const correct = useCorrect(shift)
  // nilai saat dialog dibuka: fuel shift berjalan terus naik, isian yang tidak disentuh tidak boleh tersimpan
  const [liters] = useState(current)
  const [text, setText] = useState(fmtHmInput(liters))
  const value = parseHm(text)
  return (
    <ReasonDialog
      title={tr('Ubah fuel {0}', unitId)}
      description={tr('Total pemakaian satu shift. Sekarang {0}.', fmtQty(liters, 'L', 1))}
      submitLabel={tr('Simpan')}
      valid={value != null && Math.abs(value - liters) >= 0.05}
      onClose={onClose}
      onSubmit={async (reason) => {
        await correct({ type: 'fuel', unitId, liters: value ?? 0 }, reason)
        return tr('Fuel {0} diubah', unitId)
      }}
    >
      <Field label={tr('Fuel satu shift')} required>
        <NumberInput label={tr('Fuel satu shift')} value={text} onChange={setText} unit="L" />
      </Field>
    </ReasonDialog>
  )
}

const hmText = (v: number | null) => (v == null ? '' : fmtHmInput(v))

export function SessionHmDialog({ shift, session: s, onClose }: Props & { session: CutoverSession }) {
  const correct = useCorrect(shift)
  const [login, setLogin] = useState(hmText(s.hmLogin))
  const [logout, setLogout] = useState(hmText(s.hmLogout))
  const a = parseHm(login)
  const b = parseHm(logout)
  const typed = (login === '' || a != null) && (logout === '' || b != null)
  const reversed = a != null && b != null && b < a
  return (
    <ReasonDialog
      title={tr('Ubah HM {0}', s.operatorName)}
      description={tr('Login {0} di {1}', fmtTime(s.loginAt), s.unitId)}
      submitLabel={tr('Simpan')}
      valid={typed && !reversed && (a !== s.hmLogin || b !== s.hmLogout)}
      onClose={onClose}
      onSubmit={async (reason) => {
        await correct({ type: 'session_hm', id: s.id, hmLogin: a, hmLogout: b }, reason)
        return tr('HM {0} diubah', s.operatorName)
      }}
    >
      <div className="grid grid-cols-2 items-start gap-3">
        <Field label={tr('HM awal')} hint={tr('Desimal pakai koma')}>
          <NumberInput label={tr('HM awal')} value={login} onChange={setLogin} />
        </Field>
        <Field
          label={tr('HM akhir')}
          hint={
            s.logoutAt == null
              ? tr('Diisi setelah operator selesai shift')
              : reversed
                ? tr('Lebih kecil dari HM awal')
                : null
          }
        >
          <NumberInput label={tr('HM akhir')} value={logout} onChange={setLogout} />
        </Field>
      </div>
    </ReasonDialog>
  )
}

const STATUSES = ['operating', 'standby', 'delay', 'breakdown'] as const
export type EditStatus = (typeof STATUSES)[number]

/** Status + alasan standby/delay, dipakai koreksi riwayat dan ganti status sekarang. */
export function StatusFields({
  status,
  onStatus,
  reasonCode,
  onReason,
  statuses = STATUSES,
}: {
  status: EditStatus | ''
  onStatus: (s: EditStatus) => void
  reasonCode: string
  onReason: (c: string) => void
  statuses?: readonly EditStatus[]
}) {
  const codes = useDelayCodes()
  return (
    <>
      <Field label={tr('Status')} required>
        <SearchSelect<EditStatus | ''>
          aria-label={tr('Status')}
          className="bg-surface-1"
          value={status}
          onChange={(v) => {
            if (v) onStatus(v)
            onReason('')
          }}
          placeholder={tr('Pilih status')}
          options={statuses.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        />
      </Field>
      {status === 'standby' || status === 'delay' ? (
        <Field label={tr('Alasan {0}', STATUS_LABEL[status])} required>
          <SearchSelect
            aria-label={tr('Alasan {0}', STATUS_LABEL[status])}
            className="bg-surface-1"
            value={reasonCode}
            onChange={onReason}
            placeholder={tr('Pilih alasan')}
            options={(codes.data ?? [])
              .filter((c) => c.category === status)
              .map((c) => ({ value: c.code, label: c.name }))}
          />
        </Field>
      ) : null}
    </>
  )
}

export const needsReasonCode = (s: UnitStatus | '') => s === 'standby' || s === 'delay'

/** Ganti status unit di satu rentang jam yang sudah lewat. */
export function StateDialog({
  shift,
  unitId,
  interval,
  onClose,
}: Props & { unitId: string; interval?: StateInterval }) {
  const correct = useCorrect(shift)
  const initial = {
    from: interval ? clockOf(interval.startedAt) : '',
    to: interval?.endedAt ? clockOf(interval.endedAt) : '',
  }
  const [fromText, setFrom] = useState(initial.from)
  const [toText, setTo] = useState(initial.to)
  const [status, setStatus] = useState<EditStatus | ''>('')
  const [reasonCode, setReasonCode] = useState('')
  // jam yang tidak disentuh memakai detik aslinya, supaya tidak menyisakan potongan status beberapa detik
  const from =
    interval && fromText === initial.from ? new Date(interval.startedAt) : timeInShift(shift, fromText)
  const to =
    interval?.endedAt && toText === initial.to ? new Date(interval.endedAt) : timeInShift(shift, toText, true)
  const order = from && to && from >= to
  return (
    <ReasonDialog
      title={tr('Ubah status {0}', unitId)}
      description={tr('Catatan status di jam ini diganti. Papan Breakdown tidak ikut berubah.')}
      submitLabel={tr('Simpan')}
      valid={
        from != null && to != null && !order && status !== '' && (!needsReasonCode(status) || !!reasonCode)
      }
      onClose={onClose}
      onSubmit={async (reason) => {
        if (!from || !to || !status) return ''
        await correct(
          {
            type: 'status',
            unitId,
            from: from.toISOString(),
            to: to.toISOString(),
            status,
            reasonCode: reasonCode || null,
          },
          reason,
        )
        return tr('Status {0} diubah', unitId)
      }}
    >
      <div className="grid grid-cols-2 items-start gap-3">
        <TimeField
          id="state-from"
          label={tr('Dari jam')}
          required
          value={fromText}
          onChange={setFrom}
          error={fromText.length === 5 && !from ? tr('Di luar jam shift ini') : null}
        />
        <TimeField
          id="state-to"
          label={tr('Sampai jam')}
          required
          value={toText}
          onChange={setTo}
          error={
            toText.length === 5 && !to
              ? tr('Di luar jam shift ini')
              : order
                ? tr('Harus setelah jam mulai')
                : null
          }
        />
      </div>
      <StatusFields status={status} onStatus={setStatus} reasonCode={reasonCode} onReason={setReasonCode} />
    </ReasonDialog>
  )
}

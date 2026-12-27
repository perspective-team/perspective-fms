'use client'

import { fmtQty, fmtTime, unitLabel } from '@fms/domain'
import type { MaterialUnit } from '@fms/shared'
import { Ban, Check, Pencil, Plus, Truck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { ShiftRange, Trip } from '@/lib/cutover'
import { tr } from '@/lib/i18n'
import { SUSPECT_REASON } from '@/lib/status'
import { cn } from '@/lib/utils'
import { TripDialog, TripStatusDialog } from './correction-dialogs'
import { type Column, type Filter, ListTable } from './list-table'

function TripStatus({ trip: t }: { trip: Trip }) {
  if (t.status !== 'suspect')
    return <span>{t.status === 'manual' ? tr('Dihitung, dikoreksi') : tr('Dihitung')}</span>
  return (
    <span>
      <span className="text-st-delay">
        {t.suspectReason === 'voided' ? tr('Dibatalkan') : tr('Perlu dicek')}
      </span>
      {t.suspectReason && t.suspectReason !== 'voided' ? (
        <span className="block text-label text-ink-3">
          {SUSPECT_REASON[t.suspectReason] ?? t.suspectReason}
        </span>
      ) : null}
    </span>
  )
}

type Open = { kind: 'edit' | 'status'; trip: Trip } | { kind: 'add' } | null

/** Daftar ritase satu shift: semua unit (Cutover shift) atau satu unit (`unitId`, dari Site Monitor). */
export function TripsTable({
  shift,
  trips,
  unitId,
  initialUnit,
  canEdit,
}: {
  shift: ShiftRange
  trips: readonly Trip[]
  unitId?: string
  /** saringan unit awal */
  initialUnit?: string
  canEdit: boolean
}) {
  const [open, setOpen] = useState<Open>(null)
  const columns: Column<Trip>[] = [
    {
      key: 'dumpEndAt',
      label: tr('Jam buang'),
      cell: (t) => <span className="tabular">{fmtTime(t.dumpEndAt)}</span>,
    },
    ...(unitId
      ? []
      : [
          {
            key: 'unitId',
            label: tr('Unit'),
            cell: (t: Trip) => <span className="font-semibold">{t.unitId}</span>,
          } as const,
        ]),
    { key: 'operatorName', label: tr('Operator'), cell: (t) => t.operatorName ?? '-' },
    { key: 'materialName', label: tr('Material'), cell: (t) => t.materialName },
    {
      key: 'payload',
      label: 'Payload',
      numeric: true,
      cell: (t) => (
        <span className={cn(t.status === 'suspect' && 'text-ink-3 line-through')}>
          {fmtQty(t.payload, unitLabel(t.materialUnit as MaterialUnit), 1)}
        </span>
      ),
    },
    { key: 'loadName', label: tr('Front loading'), cell: (t) => t.loadName ?? '-' },
    { key: 'dumpName', label: tr('Dumping'), cell: (t) => t.dumpName ?? '-' },
    { key: 'status', label: tr('Status ritase'), cell: (t) => <TripStatus trip={t} /> },
  ]
  const filters = useMemo((): Filter<Trip>[] => {
    const units = [...new Set(trips.map((t) => t.unitId))].sort()
    return [
      ...(unitId
        ? []
        : [
            {
              key: 'unit',
              label: tr('Unit'),
              all: tr('Semua unit'),
              options: units.map((u) => ({ value: u, label: u })),
              match: (t: Trip, v: string) => t.unitId === v,
              initial: initialUnit,
            },
          ]),
      {
        key: 'status',
        label: tr('Status ritase'),
        all: tr('Semua ritase'),
        options: [
          { value: 'valid', label: tr('Dihitung') },
          { value: 'manual', label: tr('Dihitung, dikoreksi') },
          { value: 'suspect', label: tr('Perlu dicek atau tidak dihitung') },
        ],
        match: (t: Trip, v: string) => t.status === v,
      },
    ]
  }, [trips, unitId, initialUnit])

  return (
    <>
      <ListTable
        label={tr('Daftar ritase')}
        rows={trips}
        columns={columns}
        rowKey={(t) => t.id}
        search={(t) => [t.unitId, t.operatorName, t.materialName, t.loadName, t.dumpName]}
        searchLabel={tr('Cari unit, operator, atau lokasi')}
        filters={filters}
        initialSort={{ key: 'dumpEndAt', dir: 'desc' }}
        toolbar={
          canEdit ? (
            <Button size="sm" onClick={() => setOpen({ kind: 'add' })}>
              <Plus aria-hidden /> {tr('Tambah ritase')}
            </Button>
          ) : null
        }
        actions={
          canEdit
            ? (t) =>
                t.status === 'suspect' ? (
                  <Button variant="outline" size="sm" onClick={() => setOpen({ kind: 'status', trip: t })}>
                    <Check aria-hidden /> {tr('Hitung')}
                  </Button>
                ) : (
                  <span className="inline-flex gap-1.5">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={tr('Ubah ritase {0} jam {1}', t.unitId, fmtTime(t.dumpEndAt))}
                      onClick={() => setOpen({ kind: 'edit', trip: t })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={tr('Jangan hitung ritase {0} jam {1}', t.unitId, fmtTime(t.dumpEndAt))}
                      onClick={() => setOpen({ kind: 'status', trip: t })}
                    >
                      <Ban aria-hidden />
                    </Button>
                  </span>
                )
            : undefined
        }
        empty={{
          icon: Truck,
          title: tr('Belum ada ritase'),
          description: tr('Ritase muncul begitu truk selesai buang.'),
        }}
      />
      {open?.kind === 'edit' ? (
        <TripDialog shift={shift} trip={open.trip} onClose={() => setOpen(null)} />
      ) : open?.kind === 'status' ? (
        <TripStatusDialog shift={shift} trip={open.trip} onClose={() => setOpen(null)} />
      ) : open?.kind === 'add' ? (
        <TripDialog
          shift={shift}
          unitId={unitId}
          like={unitId ? trips.find((t) => t.status !== 'suspect') : undefined}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  )
}

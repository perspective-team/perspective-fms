'use client'

import { fmtNumber, fmtQty } from '@fms/domain'
import type { TabletAssignment } from '@fms/shared'
import {
  ClipboardList,
  Clock,
  Flag,
  Layers,
  type LucideIcon,
  MapPin,
  Play,
  Shovel,
  Target,
  TriangleAlert,
  Truck,
  UserRound,
} from 'lucide-react'
import { Fragment } from 'react'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { pendingAssignText } from '@/lib/orders'
import { cn } from '@/lib/utils'
import { assignedByText } from './assignment-view'

type Row = { key: string; label: string; value: string; sub?: string[] }

const ROW_ICON: Record<string, LucideIcon> = {
  loader: Shovel,
  load: MapPin,
  dump: Flag,
  material: Layers,
  target: Target,
  trucks: Truck,
  from: UserRound,
}

/** Label baris dengan ikon (kartu dan panel kanan pakai yang sama). */
function RowLabel({ r }: { r: Row }) {
  const Icon = ROW_ICON[r.key]
  return (
    <dt className="flex items-center gap-1.5 text-dense text-ink-2">
      {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
      {r.label}
    </dt>
  )
}

function RowSub({ sub }: { sub: string[] }) {
  return (
    <dd className="text-dense text-ink-2">
      {/* kode unit tidak dipotong di tanda hubung */}
      {sub.map((code, i) => (
        <Fragment key={code}>
          {i > 0 ? ', ' : null}
          <span className="whitespace-nowrap">{code}</span>
        </Fragment>
      ))}
    </dd>
  )
}

/** "Overburden (BCM)" */
function materialText(a: TabletAssignment): string | null {
  return a.material ? `${a.material.name} (${a.material.unit})` : null
}

function targetText(a: TabletAssignment): string | null {
  if (a.target?.ritase) return tr('{0} rit per shift', fmtNumber(a.target.ritase))
  if (a.target?.production) return tr('{0} per shift', fmtQty(a.target.production, a.target.unit ?? ''))
  return null
}

function loaderText(a: TabletAssignment): string | null {
  if (!a.loader) return null
  return a.loader.operatorName ? `${a.loader.unitId}, ${a.loader.operatorName}` : a.loader.unitId
}

/** Baris isi kartu per jenis penugasan; baris tanpa nilai dibuang. */
function rowsFor(a: TabletAssignment, now: string): Row[] {
  const from = { key: 'from', label: tr('Dari'), value: assignedByText(a, now) }
  const place = [
    { key: 'load', label: tr('Titik muat'), value: a.load?.name ?? null },
    {
      key: 'dump',
      label: tr('Titik buang'),
      value: a.dump ? (a.dumpOverridden ? `${a.dump.name} ${tr('(diubah)')}` : a.dump.name) : null,
    },
    { key: 'material', label: tr('Material'), value: materialText(a) },
  ]
  const rows: { key: string; label: string; value: string | null; sub?: string[] }[] =
    a.kind === 'fleet'
      ? [
          { key: 'loader', label: tr('Alat muat'), value: loaderText(a) },
          ...place,
          { key: 'target', label: tr('Target'), value: targetText(a) },
          from,
        ]
      : a.kind === 'loader'
        ? [
            ...place,
            {
              key: 'trucks',
              label: tr('Truk'),
              value: tr('{0} truk', fmtNumber(a.trucks?.length ?? 0)),
              sub: a.trucks && a.trucks.length > 0 ? a.trucks : undefined,
            },
            { key: 'target', label: tr('Target'), value: targetText(a) },
            from,
          ]
        : []
  return rows.filter((r): r is Row => r.value !== null)
}

function headline(a: TabletAssignment): string {
  if (a.kind === 'support') return a.task ?? tr('Tugas')
  if (a.kind === 'none') return tr('Menunggu arahan dispatcher')
  return a.fleetName ?? a.fleetId ?? ''
}

/**
 * Kartu penugasan di panel kanan (HP: di bawah peta), satu komponen untuk dua tahap:
 * - `start` ada: Arahan penugasan setelah P2H lolos (unit Standby S04/S06), dengan baris "Dari" dan tombol
 *   Lapor kendala (membuka lembar Laporan Event) + Mulai kerja (tidak ada kalau belum ada penugasan). Peta bebas.
 * - tanpa `start`: Penugasan aktif setelah Mulai kerja; "Dari" dibuang, HP menyembunyikan Material dan Target.
 */
export function AssignmentPanel({
  assignment: a,
  now,
  start,
  className,
}: {
  assignment: TabletAssignment
  now: string
  /** `resume`: kerja sudah pernah dimulai di sesi ini (Standby di tengah shift), tombol jadi Lanjut kerja */
  start?: { busy: boolean; resume?: boolean; onStart: () => void; onReport: () => void }
  className?: string
}) {
  const pre = start !== undefined
  const rows = rowsFor(a, now).filter((r) => pre || r.key !== 'from')
  const canStart = a.kind !== 'none'
  const label = pre ? tr('Arahan penugasan') : tr('Penugasan aktif')
  return (
    <section
      aria-label={label}
      className={cn(
        'flex flex-col gap-2 rounded-control bg-surface-1 p-4 max-md:p-3',
        pre ? 'border-2 border-accent-line' : 'border border-line',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col">
        <span
          className={cn(
            'flex items-center gap-1.5 text-dense',
            pre ? 'font-medium text-accent-text' : 'text-ink-2',
          )}
        >
          <ClipboardList className="size-4 shrink-0" aria-hidden />
          {label}
        </span>
        <span className="text-section font-semibold text-ink">{headline(a)}</span>
        {pre ? (
          <p className="text-dense text-ink-2">
            {a.kind !== 'none'
              ? start?.resume
                ? tr('Unit tetap diam sampai Lanjut kerja ditekan.')
                : tr('Unit tetap diam sampai Mulai kerja ditekan.')
              : a.fleetName
                ? tr('{0} belum aktif. Tunggu dispatcher mengaktifkan fleet.', a.fleetName)
                : tr('Unit ini belum punya penugasan. Dispatcher akan mengirim perintah ke tablet ini.')}
          </p>
        ) : null}
        {a.pending ? (
          <p className="mt-1 flex items-center gap-1.5 text-dense font-medium text-accent-text">
            <Clock className="size-4 shrink-0" aria-hidden />
            {pendingAssignText(a.pending)}
          </p>
        ) : null}
      </div>
      {rows.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          {rows.map((r) => (
            <div
              key={r.key}
              // HP setelah Mulai kerja: Material dan Target disembunyikan supaya peta tetap kelihatan
              className={cn(
                'flex min-w-0 flex-col',
                !pre && (r.key === 'material' || r.key === 'target') && 'max-md:hidden',
              )}
            >
              <RowLabel r={r} />
              <dd className="text-ui font-semibold break-words text-ink">{r.value}</dd>
              {r.sub ? <RowSub sub={r.sub} /> : null}
            </div>
          ))}
        </dl>
      ) : null}
      {start ? (
        <div className="mt-1 grid grid-cols-2 gap-2">
          {/* warna keputusan Abel 8 Nov: kendala kuning, mulai kerja hijau (warna Operasi) */}
          <Button
            size="touch"
            className={cn('h-16 px-3', !canStart && 'col-span-2')}
            onClick={start.onReport}
          >
            <TriangleAlert /> {tr('Lapor kendala')}
          </Button>
          {canStart ? (
            <Button
              variant="success"
              size="touch"
              className="h-16 px-3"
              disabled={start.busy}
              onClick={start.onStart}
            >
              <Play /> {start.resume ? tr('Lanjut kerja') : tr('Mulai kerja')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

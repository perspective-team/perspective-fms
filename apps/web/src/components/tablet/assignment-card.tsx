'use client'

import { fmtNumber, fmtQty } from '@fms/domain'
import type { TabletAssignment } from '@fms/shared'
import {
  ClipboardList,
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
    { key: 'dump', label: tr('Titik buang'), value: a.dump?.name ?? null },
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
 * Kartu besar Arahan penugasan setelah P2H lolos (unit Standby S04/S06). Isi sesuai jenis penugasan, tombol utama
 * Mulai kerja (tidak ada kalau belum ada penugasan) dan Lapor kendala (membuka Problem productivity).
 */
export function AssignmentCard({
  assignment: a,
  now,
  busy,
  onStart,
  onReport,
  className,
}: {
  assignment: TabletAssignment
  now: string
  busy: boolean
  onStart: () => void
  onReport: () => void
  className?: string
}) {
  const rows = rowsFor(a, now)
  const canStart = a.kind !== 'none'
  return (
    <section
      aria-label={tr('Arahan penugasan')}
      className={cn(
        'flex flex-col gap-4 rounded-float border-2 border-accent bg-surface-1 p-5 shadow-float max-md:gap-3 max-md:rounded-none max-md:border-x-0 max-md:border-t-0 max-md:border-b-2 max-md:p-4 max-md:shadow-none',
        className,
      )}
    >
      <div className="flex items-start gap-5 max-md:flex-col max-md:gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-2 text-dense font-medium text-accent-text">
            <ClipboardList className="size-4 shrink-0" aria-hidden />
            {tr('Arahan penugasan')}
          </span>
          <h2 className="text-title font-semibold text-ink">{headline(a)}</h2>
          {a.kind === 'none' ? (
            <p className="text-section text-ink-2">
              {a.fleetName
                ? tr('{0} belum aktif. Tunggu dispatcher mengaktifkan fleet.', a.fleetName)
                : tr('Unit ini belum punya penugasan. Dispatcher akan mengirim perintah ke tablet ini.')}
            </p>
          ) : (
            <p className="text-section text-ink-2">{tr('Unit tetap diam sampai Mulai kerja ditekan.')}</p>
          )}
        </div>
        <div className="flex shrink-0 gap-3 max-md:grid max-md:w-full max-md:grid-cols-2">
          {/* warna keputusan Abel 8 Nov: kendala kuning, mulai kerja hijau (warna Operasi) */}
          <Button
            size="touch"
            className={cn('h-20 max-md:h-16 max-md:px-3', !canStart && 'max-md:col-span-2')}
            onClick={onReport}
          >
            <TriangleAlert /> {tr('Lapor kendala')}
          </Button>
          {canStart ? (
            <Button
              variant="success"
              size="touch"
              className="h-20 px-10 text-title max-md:h-16 max-md:px-3 max-md:text-section"
              disabled={busy}
              onClick={onStart}
            >
              <Play /> {tr('Mulai kerja')}
            </Button>
          ) : null}
        </div>
      </div>
      {rows.length > 0 ? (
        <dl className="grid grid-cols-3 gap-x-6 gap-y-3 border-t border-line pt-4 max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-2 max-md:pt-3">
          {rows.map((r) => (
            <div key={r.key} className="flex min-w-0 flex-col">
              <RowLabel r={r} />
              <dd className="text-section font-semibold break-words text-ink">{r.value}</dd>
              {r.sub ? <RowSub sub={r.sub} /> : null}
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

/**
 * Penugasan aktif di panel kanan setelah Mulai kerja (di bawah Status): judul + baris berlabel dan berikon
 * (Alat muat, Titik muat, Titik buang, Material, Target). "Dari" cuma di kartu besar supaya panel muat.
 */
export function AssignmentPanel({
  assignment: a,
  now,
  className,
}: {
  assignment: TabletAssignment
  now: string
  className?: string
}) {
  const rows = rowsFor(a, now).filter((r) => r.key !== 'from')
  return (
    <section aria-label={tr('Penugasan aktif')} className={cn('flex flex-col gap-2', className)}>
      <div className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5 text-dense text-ink-2">
          <ClipboardList className="size-4 shrink-0" aria-hidden />
          {tr('Penugasan aktif')}
        </span>
        <span className="text-section font-semibold text-ink">{headline(a)}</span>
      </div>
      {rows.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          {rows.map((r) => (
            <div
              key={r.key}
              // HP: Material dan Target disembunyikan supaya peta tetap kelihatan
              className={cn(
                'flex min-w-0 flex-col',
                (r.key === 'material' || r.key === 'target') && 'max-md:hidden',
              )}
            >
              <RowLabel r={r} />
              <dd className="text-ui font-semibold break-words text-ink">{r.value}</dd>
              {r.sub ? <RowSub sub={r.sub} /> : null}
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

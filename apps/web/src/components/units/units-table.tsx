'use client'

import { fmtDuration, fmtNumber, fmtQty } from '@fms/domain'
import { isLoader } from '@fms/shared'
import { ArrowDown, ArrowUp, ArrowUpDown, Timer } from 'lucide-react'
import type { Route } from 'next'
import { useShallow } from 'zustand/react/shallow'
import { StatusBadge } from '@/components/live/status-badge'
import { SiteLink as Link } from '@/components/site-link'
import { useShowAll } from '@/components/ui/show-all'
import { tr } from '@/lib/i18n'
import { siteNow, stopStarts, useUnits } from '@/lib/live/store'
import { type FleetMaster, type UnitMaster, useReasonName } from '@/lib/queries'
import { reasonText } from '@/lib/status'
import { type SortKey, type StopReason, stopLabel, stopReason, type UnitSort } from '@/lib/units'
import type { UnitsSummary } from '@/lib/units-queries'
import { cn } from '@/lib/utils'

type SummaryRow = UnitsSummary['rows'][number]
type Col = { key: SortKey; label: string; num?: boolean }

const CELL = 'h-12 px-4 border-b border-line-subtle whitespace-nowrap'

export function UnitsTable({
  ids,
  master,
  fleets,
  names,
  summary,
  sort,
  onSort,
  canProduction,
  canFuel,
}: {
  ids: string[]
  master: UnitMaster[]
  fleets: FleetMaster[]
  names: ReadonlyMap<string, string>
  summary: ReadonlyMap<string, SummaryRow>
  sort: UnitSort
  onSort: (key: SortKey) => void
  canProduction: boolean
  canFuel: boolean
}) {
  const cols: Col[] = [
    { key: 'id', label: tr('Unit') },
    { key: 'status', label: tr('Status') },
    { key: 'operator', label: tr('Operator') },
    { key: 'fleet', label: tr('Fleet') },
    { key: 'rit', label: tr('Rit'), num: true },
    ...(canProduction ? [{ key: 'volume' as const, label: tr('Produksi'), num: true }] : []),
    { key: 'hm', label: tr('HM'), num: true },
    ...(canFuel ? [{ key: 'fuel' as const, label: tr('Fuel shift'), num: true }] : []),
  ]
  const { visible, toggle } = useShowAll(ids)
  const unitOf = new Map(master.map((u) => [u.id, u]))
  const fleetName = new Map(fleets.map((f) => [f.id, f.name]))

  return (
    <>
      <div className="overflow-x-auto rounded-control border border-line bg-surface-1 lg:overflow-x-clip">
        <table aria-label={tr('Daftar unit')} className="w-full border-separate border-spacing-0 text-ui">
          <thead className="text-left text-label text-ink-2">
            <tr>
              {cols.map((c) => {
                const active = sort.key === c.key
                const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className="sticky top-0 z-10 h-11 border-b border-line bg-surface-1 px-4 font-medium whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => onSort(c.key)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-sign hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-line',
                        c.num && 'flex w-full justify-end',
                        active && 'text-ink',
                      )}
                    >
                      {c.label}
                      <Icon
                        className={cn('size-3.5', active ? 'text-accent-text' : 'text-ink-3')}
                        aria-hidden
                      />
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((id) => (
              <UnitRow
                key={id}
                id={id}
                unit={unitOf.get(id)}
                fleetName={fleetName}
                names={names}
                summary={summary.get(id)}
                canProduction={canProduction}
                canFuel={canFuel}
              />
            ))}
          </tbody>
        </table>
      </div>
      {toggle}
    </>
  )
}

/** Keterangan unit diam saat operasi di sel status: alasan (kecuali delay, sudah di lencana) + lama diam. */
function StopNote({ reason, minutes }: { reason: StopReason; minutes: number | null }) {
  const label = stopLabel(reason)
  const dur = minutes == null ? null : minutes < 1 ? tr('< 1 mnt') : fmtDuration(minutes * 60)
  return (
    <span data-stop={reason} className="ml-2 inline-flex items-center gap-1.5 text-dense text-ink-2">
      {label ? <span className={cn(reason === 'unknown' && 'text-st-delay')}>{label}</span> : null}
      {dur ? (
        <span className="tabular inline-flex items-center gap-1 text-ink-3" title={tr('Lama diam')}>
          <Timer className="size-3.5" aria-hidden />
          <span className="sr-only">{tr('Lama diam')}</span>
          {dur}
        </span>
      ) : null}
    </span>
  )
}

function UnitRow({
  id,
  unit,
  fleetName,
  names,
  summary,
  canProduction,
  canFuel,
}: {
  id: string
  unit: UnitMaster | undefined
  fleetName: ReadonlyMap<string, string>
  names: ReadonlyMap<string, string>
  summary: SummaryRow | undefined
  canProduction: boolean
  canFuel: boolean
}) {
  // langganan field yang tampil saja: posisi baru tiap detik tidak memicu render ulang baris
  const live = useUnits(
    useShallow((s) => {
      const u = s.units[id]
      return {
        st: u?.st,
        rs: u?.rs,
        rit: u?.rit,
        fl: u?.fl,
        hm: u?.hm,
        operatorId: u?.operatorId,
        loggedIn: u?.loggedIn,
        stop: u ? stopReason(u) : null,
        // lama diam dalam menit penuh, jadi baris cuma render ulang sekali per menit
        stopMin: stopStarts.has(id)
          ? Math.floor((siteNow().getTime() - (stopStarts.get(id) ?? 0)) / 60_000)
          : null,
      }
    }),
  )
  const reasonName = useReasonName(live.rs)
  const operator = live.loggedIn && live.operatorId ? (names.get(live.operatorId) ?? live.operatorId) : null
  const fleet = live.st ? live.fl : (unit?.fleetId ?? null)
  const hm = live.hm ?? summary?.hmLast ?? null
  const td = cn(CELL, 'text-ink')
  const num = cn(CELL, 'tabular text-right text-ink')

  return (
    <tr className="relative even:bg-row-alt hover:bg-surface-2">
      <th scope="row" className={cn(CELL, 'text-left font-normal')}>
        <Link
          href={`/units/${id}` as Route}
          className="font-semibold text-ink outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-accent-line focus-visible:after:ring-inset"
        >
          {id}
        </Link>
        {unit ? <span className="ml-2 text-dense text-ink-3">{unit.model}</span> : null}
      </th>
      <td className={td}>
        {live.st ? (
          <StatusBadge
            status={live.st}
            reason={reasonText(live.rs, reasonName)}
            fixed
            className="text-dense"
          />
        ) : (
          '-'
        )}
        {live.stop ? <StopNote reason={live.stop} minutes={live.stopMin} /> : null}
      </td>
      <td className={cn(td, operator ? '' : 'text-ink-3')}>{operator ?? '-'}</td>
      <td className={cn(td, 'text-ink-2')}>{fleet ? (fleetName.get(fleet) ?? fleet) : '-'}</td>
      <td className={num}>{isLoader(unit?.cls) ? '-' : fmtNumber(live.rit)}</td>
      {canProduction ? (
        <td className={num}>
          {summary?.volume == null
            ? '-'
            : summary.materialUnit
              ? fmtQty(summary.volume, summary.materialUnit)
              : fmtNumber(summary.volume)}
        </td>
      ) : null}
      <td className={num}>{fmtNumber(hm, 1)}</td>
      {canFuel ? <td className={num}>{fmtQty(summary?.fuelUsedL, 'L')}</td> : null}
    </tr>
  )
}

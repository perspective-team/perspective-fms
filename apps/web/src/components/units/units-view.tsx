'use client'

import { fmtNumber } from '@fms/domain'
import { CirclePause, FileSpreadsheet, Search, Truck, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localized, tr } from '@/lib/i18n'
import { useUnits, useUnitsField } from '@/lib/live/store'
import { useFleets, useOperators, useUnitsMaster } from '@/lib/queries'
import { STATUS_DOT, STATUS_LABEL } from '@/lib/status'
import {
  type ClassChip,
  orderUnits,
  type StatusBox,
  statusBox,
  stopReason,
  type UnitFilters,
  type UnitListRow,
  type UnitSort,
} from '@/lib/units'
import { useUnitsSummary } from '@/lib/units-queries'
import { cn } from '@/lib/utils'
import { UnitsTable } from './units-table'

const BOXES: StatusBox[] = ['operating', 'delay', 'standby', 'breakdown']
const CHIPS: ClassChip[] = ['all', 'hauler', 'excavator', 'support']
const CHIP_LABEL: Record<ClassChip, string> = localized({
  all: 'Semua',
  hauler: 'Hauler',
  excavator: 'Excavator',
  support: 'Support',
})
const NO_FILTER: UnitFilters = { q: '', cls: 'all', fleet: null, box: null }
const ALL_FLEETS = '__all'

export function UnitsView({ canProduction, canFuel }: { canProduction: boolean; canFuel: boolean }) {
  const master = useUnitsMaster()
  const fleets = useFleets()
  const operators = useOperators()
  const summary = useUnitsSummary()
  const st = useUnitsField('st')
  const liveReady = useUnits((s) => Object.keys(s.units).length > 0)
  // id unit yang diam saat operasi; daftar baru cuma kalau anggotanya berubah, bukan tiap posisi baru
  const stoppedIds = useUnits(
    useShallow((s) =>
      Object.values(s.units)
        .filter((u) => stopReason(u) !== null)
        .map((u) => u.id),
    ),
  )
  const [filters, setFilters] = useState<UnitFilters>(NO_FILTER)
  const [sort, setSort] = useState<UnitSort>({ key: 'id', dir: 'asc' })
  const [order, setOrder] = useState<string[] | null>(null)

  const counts = useMemo(() => {
    const c: Record<StatusBox, number> = { operating: 0, delay: 0, standby: 0, breakdown: 0 }
    for (const u of master.data ?? []) {
      const b = statusBox(st[u.id])
      if (b) c[b]++
    }
    return c
  }, [master.data, st])

  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  const byUnit = useMemo(() => new Map((summary.data?.rows ?? []).map((r) => [r.unitId, r])), [summary.data])

  // Urutan beku: cuma dihitung ulang saat saringan/urutan berubah atau data pertama kali siap,
  // perubahan live sesudahnya cuma mengganti isi sel.
  const masterReady = Boolean(master.data)
  const extrasReady = Boolean(summary.data) && Boolean(operators.data)
  // saringan "Diam saat operasi" aktif: daftar ikut berubah begitu unit mulai/berhenti diam
  const stoppedKey = filters.stopped ? stoppedIds.join(',') : ''
  // biome-ignore lint/correctness/useExhaustiveDependencies: sengaja tidak ikut tiap perubahan live/summary
  useEffect(() => {
    if (!master.data) return
    const live = useUnits.getState().units
    const stopped = new Set(stoppedIds)
    const rows: UnitListRow[] = master.data.map((u) => {
      const l = live[u.id]
      const s = byUnit.get(u.id)
      return {
        id: u.id,
        cls: u.cls,
        status: l?.st ?? null,
        operatorName: l?.loggedIn && l.operatorId ? (names.get(l.operatorId) ?? l.operatorId) : null,
        fleetId: l ? l.fl : u.fleetId,
        rit: u.cls === 'excavator' ? null : (l?.rit ?? null),
        volume: s?.volume ?? null,
        hm: l?.hm ?? s?.hmLast ?? null,
        fuelUsedL: s?.fuelUsedL ?? null,
        stopped: stopped.has(u.id),
      }
    })
    setOrder(orderUnits(rows, filters, sort))
  }, [filters, sort, masterReady, liveReady, extrasReady, stoppedKey])

  const set = (patch: Partial<UnitFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const filtered =
    filters.q.trim() !== '' ||
    filters.cls !== 'all' ||
    filters.fleet !== null ||
    filters.box !== null ||
    filters.stopped === true
  const shown = order ?? []
  const exportHref = `/api/units/export?ids=${shown.join(',')}`

  return (
    <PageBody>
      <PageHeader
        title={tr('Unit')}
        description={tr(
          'Semua unit site dengan status live, operator yang login, dan angka shift berjalan. Klik baris untuk rincian.',
        )}
        actions={
          shown.length > 0 ? (
            <Button asChild>
              <a href={exportHref} download>
                <FileSpreadsheet /> Export Excel
              </a>
            </Button>
          ) : (
            <Button disabled>
              <FileSpreadsheet /> Export Excel
            </Button>
          )
        }
      />

      <fieldset className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <legend className="sr-only">{tr('Jumlah unit per status')}</legend>
        {BOXES.map((b) => {
          const on = filters.box === b
          return (
            <button
              key={b}
              type="button"
              aria-pressed={on}
              onClick={() => set({ box: on ? null : b })}
              className={cn(
                'flex items-center justify-between gap-3 rounded-control border px-4 py-3 text-left transition-colors',
                on ? 'border-accent bg-surface-3' : 'border-line bg-surface-1 hover:bg-surface-2',
              )}
            >
              <span className="flex items-center gap-2 text-ui text-ink-2">
                <span aria-hidden className={cn('size-2.5 rounded-full', STATUS_DOT[b])} />
                {STATUS_LABEL[b]}
              </span>
              <span data-count className="stretch-condensed tabular text-kpi font-semibold text-ink">
                {master.data ? fmtNumber(counts[b]) : '-'}
              </span>
            </button>
          )
        })}
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={tr('Cari kode unit atau operator')}
            aria-label={tr('Cari kode unit atau operator')}
            className="h-9 w-full rounded-control border border-line bg-surface-2 pr-8 pl-8 text-dense text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {filters.q ? (
            <button
              type="button"
              onClick={() => set({ q: '' })}
              aria-label={tr('Hapus pencarian')}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <fieldset className="flex gap-1">
          <legend className="sr-only">{tr('Jenis unit')}</legend>
          {CHIPS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={filters.cls === c}
              onClick={() => set({ cls: c })}
              className={cn(
                'h-9 rounded-control border px-3 text-dense',
                filters.cls === c
                  ? 'border-accent/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {CHIP_LABEL[c]}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          aria-pressed={filters.stopped === true}
          onClick={() => set({ stopped: !filters.stopped })}
          title={tr('Unit Operasi atau Delay yang speed-nya 0, beserta alasannya')}
          className={cn(
            'flex h-9 items-center gap-2 rounded-control border px-3 text-dense',
            filters.stopped
              ? 'border-accent/60 bg-surface-3 text-ink'
              : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          <CirclePause className="size-4" aria-hidden />
          {tr('Diam saat operasi')}
          <span data-count className="tabular font-semibold text-ink">
            {liveReady ? fmtNumber(stoppedIds.length) : '-'}
          </span>
        </button>
        <Select
          value={filters.fleet ?? ALL_FLEETS}
          onValueChange={(v) => set({ fleet: v === ALL_FLEETS ? null : v })}
        >
          <SelectTrigger
            aria-label={tr('Fleet')}
            className="h-9 min-w-44 rounded-control bg-surface-2 text-dense text-ink"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-line">
            <SelectItem value={ALL_FLEETS} className="text-dense">
              {tr('Semua fleet')}
            </SelectItem>
            {(fleets.data ?? []).map((f) => (
              <SelectItem key={f.id} value={f.id} className="text-dense">
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {master.isPending || (master.data && order === null) ? (
        <LoadingRows rows={8} />
      ) : master.isError ? (
        <ErrorState
          title={tr('Daftar unit belum bisa dimuat')}
          message={master.error.message}
          onRetry={() => void master.refetch()}
        />
      ) : master.data?.length === 0 ? (
        <EmptyState
          className="min-h-96"
          icon={Truck}
          title={tr('Belum ada unit')}
          description={tr('Unit ditambahkan di Master data.')}
        />
      ) : shown.length === 0 && filtered ? (
        <EmptyState
          className="min-h-96"
          icon={Search}
          title={tr('Tidak ada unit yang cocok')}
          description={tr('Kata cari dan saringan tidak cocok dengan unit mana pun.')}
          action={
            <Button variant="secondary" size="sm" onClick={() => setFilters(NO_FILTER)}>
              {tr('Hapus saringan')}
            </Button>
          }
        />
      ) : (
        <UnitsTable
          ids={shown}
          master={master.data ?? []}
          fleets={fleets.data ?? []}
          names={names}
          summary={byUnit}
          sort={sort}
          onSort={(key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))}
          canProduction={canProduction}
          canFuel={canFuel}
        />
      )}
    </PageBody>
  )
}

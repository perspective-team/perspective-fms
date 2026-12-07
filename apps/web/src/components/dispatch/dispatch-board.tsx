'use client'

import {
  classifyMatchFactor,
  fleetFigures,
  fmtDuration,
  fmtNumber,
  fmtTimeSec,
  isOutOfService,
  nominalPayload,
  shiftAt,
  splitWorkingTrucks,
} from '@fms/domain'
import type { UnitStatus } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CircleCheck,
  Clock,
  Lightbulb,
  MapPin,
  MoreVertical,
  Power,
  Search,
  Wrench,
} from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoadBadge } from '@/components/live/load-badge'
import { Badge, StatusBadge } from '@/components/live/status-badge'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useEventRefetch } from '@/lib/live/event-refetch'
import { liveOperator } from '@/lib/live/operator'
import { siteNow, useLive, useUnits, useUnitsField } from '@/lib/live/store'
import { payloadRowsFrom, useMaterials } from '@/lib/materials'
import { ORDER_STATUS_LABEL, ORDER_TONE, type OrderLite, orderText } from '@/lib/orders'
import { useOperators } from '@/lib/queries'
import { ACTIVITY_LABEL, STATUS_DOT, STATUS_LABEL, STATUS_TONE } from '@/lib/status'
import { cn } from '@/lib/utils'
import { filterFleetTrucks, matchesText } from './fleet-search'
import { MatchFactorGauge } from './mf-gauge'
import { OutTrucksNote } from './out-trucks-note'
import { ReplacementSheet } from './replacement-sheet'
import { SearchBox, useSearchQuery } from './search-box'
import { truckBadges } from './truck-badges'

type Fleet = {
  id: string
  name: string
  loaderUnitId: string
  loaderModel: string
  materialCode: string
  materialName: string
  materialUnit: string
  isActive: boolean
  loadName: string | null
  dumpName: string | null
  haulKm: number | null
  /** pit tempat front alat muat sekarang (posisi excavator, cadangan pusat area muat); null = di luar pit */
  pitName?: string | null
  calibration: { load_min: number; cycle_time_min_no_queue: number; truck_model: string }
  loaderCrewAName: string | null
  loaderCrewBName: string | null
}
type Truck = {
  id: string
  modelId: string
  fleetId: string | null
  crewAName: string | null
  crewBName: string | null
  /** sesi tablet terbuka (operator asli memegang unit); null = dijalankan simulator */
  session: { operatorName: string; loginAt: string; acknowledged: boolean } | null
}
type Suggestion = {
  id: number
  fromFleetId: string
  toFleetId: string
  unitIds: string[]
  reason: string
  expected: {
    before: Record<string, { mf: number; queueMin: number; prodPerHour: number }>
    after: Record<string, { mf: number; queueMin: number; prodPerHour: number }>
    gain_per_hour: number
    gain_per_shift: number
    unit: string
  }
}
type Board = { now: string; fleets: Fleet[]; trucks: Truck[]; orders: OrderLite[]; suggestions: Suggestion[] }
type Preview = {
  from: { fleetId: string; before: Fig; after: Fig } | null
  to: { fleetId: string; before: Fig; after: Fig } | null
}
type Fig = { mf: number; prodPerHour: number; queueMin: number; hangMin: number }

export function DispatchBoard() {
  const qc = useQueryClient()
  const params = useSearchParams()
  const board = useQuery({
    queryKey: ['dispatch'],
    queryFn: () => api<Board>('/api/dispatch/board'),
    refetchInterval: 20_000,
  })
  const materials = useMaterials()
  const operators = useOperators()
  // nama operator dibuat sekali per papan, kartu cuma langganan operatorId/loggedIn unitnya
  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  // cuma status: posisi/speed baru tiap detik tidak membuat papan render ulang
  const stOf = useUnitsField('st')
  // operator live per unit cuma untuk pencarian, berubah saat login/logout saja
  const opIdOf = useUnitsField('operatorId')
  const loggedInOf = useUnitsField('loggedIn')
  const [search, setSearch] = useSearchQuery()
  const kpiFleets = useLive((s) => s.kpi?.fleets)
  const [move, setMove] = useState<{ unitId: string; to: string | null } | null>(null)
  const [activate, setActivate] = useState<Fleet | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [replaceFor, setReplaceFor] = useState<string | null>(null)
  const focus = params.get('unit')

  // ledakan event (aktivasi fleet 8 truk) jadi paling banyak 1 request per detik
  useEventRefetch('fms:dispatch', () => void qc.invalidateQueries({ queryKey: ['dispatch'] }))

  const order = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<OrderLite>('/api/dispatch/orders', { method: 'POST', json: body }),
    onSuccess: (o) => {
      toast.success(tr('Perintah terkirim ke {0}', o.unitId))
      void qc.invalidateQueries({ queryKey: ['dispatch'] })
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError
          ? e.message
          : tr('Perintah belum terkirim. Coba lagi saat indikator Live hijau.'),
      ),
  })
  const decide = useMutation({
    mutationFn: (v: { id: number; decision: 'approve' | 'reject' }) =>
      api(`/api/dispatch/suggestions/${v.id}/${v.decision}`, { method: 'POST' }),
    onSuccess: (_d, v) => {
      toast.success(
        v.decision === 'approve'
          ? tr('Saran disetujui, perintah terkirim ke truk terkait')
          : tr('Saran diabaikan'),
      )
      void qc.invalidateQueries({ queryKey: ['dispatch'] })
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : tr('Gagal memproses saran'))
      // saran kedaluwarsa/diganti worker (409): ambil papan baru supaya kartu basi hilang
      void qc.invalidateQueries({ queryKey: ['dispatch'] })
    },
  })
  // isPending baru terlihat setelah render berikut: klik dobel cepat jangan kirim dua permintaan
  const deciding = useRef(false)
  const decideOnce = (v: { id: number; decision: 'approve' | 'reject' }) => {
    if (deciding.current) return
    deciding.current = true
    decide.mutate(v, {
      onSettled: () => {
        deciding.current = false
      },
    })
  }
  const fleetAction = useMutation({
    mutationFn: (v: { id: string; action: 'activate' | 'deactivate'; unitIds?: string[] }) =>
      api<{ skipped?: { unitId: string; reason: string }[] }>(`/api/fleets/${v.id}/${v.action}`, {
        method: 'POST',
        json: { unitIds: v.unitIds ?? [] },
      }),
    onSuccess: (d, v) => {
      toast.success(
        v.action === 'activate'
          ? tr('Fleet diaktifkan, perintah terkirim ke truk')
          : tr('Fleet dinonaktifkan'),
      )
      for (const s of d.skipped ?? []) toast.warning(tr('{0} belum dipindah: {1}', s.unitId, s.reason))
      setActivate(null)
      void qc.invalidateQueries({ queryKey: ['dispatch'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal mengubah fleet')),
  })

  const crew = shiftAt(siteNow()).code === 'DS' ? 'A' : 'B'
  const data = board.data
  const pendingBy = useMemo(() => {
    const m = new Map<string, OrderLite>()
    for (const o of data?.orders ?? [])
      if (['sent', 'acknowledged', 'in_progress'].includes(o.status) && !m.has(o.unitId)) m.set(o.unitId, o)
    return m
  }, [data?.orders])

  if (board.isPending || materials.isPending) return <LoadingRows rows={8} />
  if (board.isError || materials.isError || !data)
    return (
      <ErrorState
        message={board.error?.message ?? materials.error?.message ?? tr('Papan dispatch gagal dimuat')}
        onRetry={() => {
          void board.refetch()
          void materials.refetch()
        }}
      />
    )
  const payloadRows = payloadRowsFrom(materials.data.materials)

  const loaderOf = (id: string) => data.fleets.find((f) => f.id === id)?.loaderUnitId ?? id
  const trucksIn = (fleetId: string | null) => data.trucks.filter((t) => t.fleetId === fleetId)
  const figure = (f: Fleet, n: number) =>
    fleetFigures({
      trucks: n,
      loadMin: f.calibration.load_min,
      cycleMinNoQueue: f.calibration.cycle_time_min_no_queue,
      payload: nominalPayload(payloadRows, f.calibration.truck_model, f.materialCode).payload,
    })

  const drop = (to: string | null) => (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(null)
    const unitId = e.dataTransfer.getData('text/unit')
    const truck = data.trucks.find((t) => t.id === unitId)
    if (!truck || truck.fleetId === to) return
    setMove({ unitId, to })
  }

  const columns = [...data.fleets.filter((f) => f.isActive), ...data.fleets.filter((f) => !f.isActive)]
  // nama operator yang sama dengan yang tampil di kartu truk
  const truckFields = (t: Truck) => [
    t.id,
    liveOperator({
      loggedIn: loggedInOf[t.id],
      operatorId: opIdOf[t.id],
      names,
      rosterName: crew === 'A' ? t.crewAName : t.crewBName,
    }).name,
  ]
  const shownColumns = columns.flatMap((f) => {
    const shown = filterFleetTrucks(
      search,
      [
        f.id,
        f.name,
        f.loaderUnitId,
        crew === 'A' ? f.loaderCrewAName : f.loaderCrewBName,
        f.materialName,
        f.loadName,
        f.dumpName,
        f.pitName,
      ],
      trucksIn(f.id),
      truckFields,
    )
    return shown ? [{ f, shown }] : []
  })
  const unassignedShown = trucksIn(null).filter((t) => matchesText(search, truckFields(t)))
  const noMatch = search.trim() !== '' && shownColumns.length === 0 && unassignedShown.length === 0

  return (
    <div className="flex flex-col gap-4">
      <SearchBox value={search} onChange={setSearch} label={tr('Cari fleet, truk, atau operator')} />
      {data.suggestions.map((s) => (
        <section
          key={s.id}
          aria-label={tr('Saran dispatch')}
          className="flex flex-wrap items-center gap-4 rounded-control border border-accent-line/60 bg-surface-1 px-4 py-3"
        >
          <Lightbulb className="size-5 shrink-0 text-accent-text" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-ui font-semibold text-ink">{s.reason}</p>
            <p className="tabular text-dense text-ink-2">
              {tr(
                'MF {0} {1} jadi {2}, MF {3} {4} jadi {5}. Sekitar +{6} {7} per shift.',
                loaderOf(s.fromFleetId),
                fmtNumber(s.expected.before[s.fromFleetId]?.mf, 2),
                fmtNumber(s.expected.after[s.fromFleetId]?.mf, 2),
                loaderOf(s.toFleetId),
                fmtNumber(s.expected.before[s.toFleetId]?.mf, 2),
                fmtNumber(s.expected.after[s.toFleetId]?.mf, 2),
                fmtNumber(s.expected.gain_per_shift),
                s.expected.unit,
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => decideOnce({ id: s.id, decision: 'approve' })} disabled={decide.isPending}>
              {tr('Setujui saran')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => decideOnce({ id: s.id, decision: 'reject' })}
              disabled={decide.isPending}
            >
              {tr('Abaikan')}
            </Button>
          </div>
        </section>
      ))}

      {noMatch ? (
        <EmptyState
          icon={Search}
          title={tr('Tidak ada fleet atau truk yang cocok')}
          description={tr(
            'Kata cari tidak cocok dengan fleet, alat muat, truk, operator, material, atau lokasi.',
          )}
          action={
            <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
              {tr('Hapus filter')}
            </Button>
          }
        />
      ) : (
        // Layar cukup tinggi: papan setinggi area konten dan scroll sendiri, supaya kartu info fleet
        // bisa sticky (overflow-x-auto memutus sticky terhadap scroll halaman). Layar pendek: seperti biasa,
        // kartu info terlalu tinggi untuk ditahan di atas.
        <div className="flex gap-3 overflow-x-auto pb-2 [@media(min-height:720px)]:max-h-[calc(100dvh-52px)] [@media(min-height:720px)]:overflow-y-auto">
          {shownColumns.map(({ f, shown }) => {
            const trucks = trucksIn(f.id)
            // truk breakdown/maintenance tetap tampil di kolom, tapi tidak dihitung di MF (sama dengan worker)
            const { out } = splitWorkingTrucks(
              trucks.map((t) => t.id),
              (id) => stOf[id],
            )
            const loaderSt = stOf[f.loaderUnitId]
            // alat muat breakdown/maintenance: fleet tidak memuat, MF 0 (sama dengan worker)
            const loaderOut = isOutOfService(loaderSt)
            const fig = figure(f, f.isActive && !loaderOut ? trucks.length - out.length : 0)
            const band = classifyMatchFactor(fig.mf)
            const measured = kpiFleets?.find((k) => k.id === f.id)
            return (
              <section
                key={f.id}
                aria-label={f.name}
                onDragOver={(e) => {
                  if (!f.isActive) return
                  e.preventDefault()
                  setDragOver(f.id)
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={f.isActive ? drop(f.id) : undefined}
                className={cn(
                  'flex w-[256px] shrink-0 flex-col rounded-control border bg-surface-1',
                  dragOver === f.id ? 'border-accent-line' : 'border-line',
                  !f.isActive && 'opacity-80',
                )}
              >
                <header className="flex flex-col gap-1 rounded-t-control border-b border-line bg-surface-1 p-3 [@media(min-height:720px)]:sticky [@media(min-height:720px)]:top-0 [@media(min-height:720px)]:z-10">
                  <span className="text-label text-ink-3">{tr('Front loading')}</span>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="stretch-condensed text-section font-semibold text-ink">
                      {f.loaderUnitId}{' '}
                      <span className="text-dense font-normal text-ink-2">{f.loaderModel}</span>
                    </h2>
                    {loaderSt ? <StatusBadge status={loaderSt} fixed className="self-center" /> : null}
                  </div>
                  <span
                    className="truncate text-label text-ink-2"
                    title={(crew === 'A' ? f.loaderCrewAName : f.loaderCrewBName) ?? undefined}
                  >
                    {(crew === 'A' ? f.loaderCrewAName : f.loaderCrewBName) ?? '-'}
                  </span>
                  {f.pitName ? (
                    <Link
                      href={`/live?unit=${f.loaderUnitId}`}
                      aria-label={tr('Buka {0} di Peta Live', f.loaderUnitId)}
                      title={tr('Buka {0} di Peta Live', f.loaderUnitId)}
                      className="inline-flex items-center gap-1 self-start rounded-sign text-label font-medium text-ink underline-offset-2 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-accent-line"
                    >
                      <MapPin className="size-3.5 shrink-0 text-ink-2" aria-hidden />
                      {tr('Front {0}', f.pitName)}
                    </Link>
                  ) : null}
                  <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-label">
                    <dt className="text-ink-3">{tr('Material')}</dt>
                    <dd className="text-ink">{f.materialName}</dd>
                    <dt className="text-ink-3">{tr('Dumping point')}</dt>
                    <dd className="text-ink">{f.dumpName ?? '-'}</dd>
                    <dt className="text-ink-3">{tr('Jarak angkut')}</dt>
                    <dd className="tabular text-ink">{f.haulKm ? `${fmtNumber(f.haulKm, 1)} km` : '-'}</dd>
                    {f.isActive ? (
                      <>
                        <dt className="text-ink-3">{tr('Produksi shift')}</dt>
                        <dd className="tabular text-ink">
                          {tr(
                            '{0} {1}, {2} rit',
                            fmtNumber(measured?.volume ?? 0),
                            f.materialUnit,
                            measured?.ritase ?? 0,
                          )}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  {f.isActive ? (
                    <div className="mt-1 flex items-end gap-3 border-t border-line-subtle pt-2">
                      <MatchFactorGauge value={fig.mf} />
                      <div className="flex flex-col pb-1">
                        <span
                          className={cn(
                            'tabular text-section font-semibold',
                            band === 'balanced'
                              ? 'text-st-operating'
                              : band === 'over'
                                ? 'text-st-delay'
                                : 'text-sev-serious',
                          )}
                        >
                          MF {fmtNumber(fig.mf, 2)}
                        </span>
                        <span className="text-label text-ink-2">
                          {loaderOut
                            ? tr('Alat muat {0}', STATUS_LABEL[loaderSt as UnitStatus].toLowerCase())
                            : band === 'over'
                              ? tr('Kelebihan truk')
                              : band === 'under'
                                ? tr('Gantung (kurang truk)')
                                : band === 'balanced'
                                  ? tr('Seimbang')
                                  : tr('Tanpa truk')}
                        </span>
                        <span className="tabular text-label text-ink-3">
                          {tr(
                            'Antri {0} mnt/rit',
                            fmtNumber(measured && measured.ritase >= 3 ? measured.queueMin : fig.queueMin, 1),
                          )}
                        </span>
                      </div>
                    </div>
                  ) : null}
                  {f.isActive ? <OutTrucksNote ids={out} /> : null}
                  {f.isActive && loaderSt === 'breakdown' ? (
                    <div className="mt-1 flex flex-col gap-1.5 rounded-control border border-st-breakdown/60 px-2 py-1.5">
                      <p className="flex items-start gap-1 text-label text-ink">
                        <Wrench className="mt-0.5 size-3 shrink-0 text-st-breakdown" aria-hidden />
                        {tr('{0} breakdown, fleet berhenti muat.', f.loaderUnitId)}
                      </p>
                      <button
                        type="button"
                        onClick={() => setReplaceFor(f.loaderUnitId)}
                        className="inline-flex h-5 items-center gap-1 self-start rounded-sign border border-st-breakdown/60 px-1.5 text-label text-ink hover:bg-surface-3"
                      >
                        <Search className="size-3 shrink-0" aria-hidden />
                        {tr('Cari pengganti')}
                      </button>
                    </div>
                  ) : null}
                  {f.isActive ? null : (
                    <Button size="sm" className="mt-1 self-start" onClick={() => setActivate(f)}>
                      <Power /> {tr('Aktifkan fleet')}
                    </Button>
                  )}
                </header>
                <div className="flex min-h-[200px] flex-1 flex-col gap-1.5 p-2">
                  {trucks.length ? (
                    <span className="px-1 text-label text-ink-3">
                      {shown.length < trucks.length
                        ? tr('Hauler ({0} dari {1})', shown.length, trucks.length)
                        : tr('Hauler ({0})', trucks.length)}
                    </span>
                  ) : null}
                  {shown.map((t) => (
                    <TruckCard
                      key={t.id}
                      t={t}
                      unit={f.materialUnit}
                      payload={nominalPayload(payloadRows, t.modelId, f.materialCode).payload}
                      crew={crew}
                      names={names}
                      order={pendingBy.get(t.id)}
                      highlighted={focus === t.id}
                      onCommand={(body) => order.mutate({ unitId: t.id, ...body })}
                      busy={
                        order.isPending &&
                        (order.variables as { unitId?: string } | undefined)?.unitId === t.id
                      }
                      onReplace={() => setReplaceFor(t.id)}
                    />
                  ))}
                  {f.isActive && trucks.length === 0 ? (
                    <p className="p-2 text-label text-ink-3">{tr('Geser truk ke sini untuk mulai.')}</p>
                  ) : null}
                </div>
                {f.isActive && trucks.length === 0 ? (
                  <button
                    type="button"
                    disabled={fleetAction.isPending}
                    onClick={() => fleetAction.mutate({ id: f.id, action: 'deactivate' })}
                    className="m-2 text-left text-label text-ink-3 hover:text-ink"
                  >
                    {tr('Nonaktifkan fleet')}
                  </button>
                ) : null}
              </section>
            )
          })}

          <section
            aria-label={tr('Tanpa assignment')}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver('none')
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={drop(null)}
            className={cn(
              'flex w-[236px] shrink-0 flex-col rounded-control border border-dashed bg-surface-1',
              dragOver === 'none' ? 'border-accent-line' : 'border-line',
            )}
          >
            <header className="rounded-t-control border-b border-line bg-surface-1 p-3 [@media(min-height:720px)]:sticky [@media(min-height:720px)]:top-0 [@media(min-height:720px)]:z-10">
              <h2 className="text-section font-semibold text-ink">{tr('Tanpa assignment')}</h2>
              <p className="text-label text-ink-2">{tr('Standby atau parkir')}</p>
            </header>
            <div className="flex flex-col gap-1.5 p-2">
              {unassignedShown.map((t) => (
                <TruckCard
                  key={t.id}
                  t={t}
                  crew={crew}
                  names={names}
                  order={pendingBy.get(t.id)}
                  highlighted={focus === t.id}
                  onCommand={(body) => order.mutate({ unitId: t.id, ...body })}
                  busy={
                    order.isPending && (order.variables as { unitId?: string } | undefined)?.unitId === t.id
                  }
                />
              ))}
            </div>
          </section>
        </div>
      )}

      <OrdersPanel orders={data.orders} loaderOf={loaderOf} />

      <MoveDialog
        move={move}
        fleets={data.fleets}
        onClose={() => setMove(null)}
        onConfirm={(m) => order.mutate({ unitId: m.unitId, kind: 'assign_fleet', fleetId: m.to })}
      />
      <ActivateDialog
        fleet={activate}
        unassigned={trucksIn(null)}
        onClose={() => setActivate(null)}
        busy={fleetAction.isPending}
        onConfirm={(ids) =>
          activate && fleetAction.mutate({ id: activate.id, action: 'activate', unitIds: ids })
        }
      />
      <ReplacementSheet unitId={replaceFor} onClose={() => setReplaceFor(null)} />
    </div>
  )
}

function TruckCard({
  t,
  unit,
  payload,
  crew,
  names,
  order,
  highlighted,
  onCommand,
  onReplace,
  busy,
}: {
  t: Truck
  /** satuan material fleet, null kalau truk tanpa assignment */
  unit?: string
  /** muatan nominal model truk untuk material fleet */
  payload?: number
  crew: 'A' | 'B'
  names: ReadonlyMap<string, string>
  order: OrderLite | undefined
  highlighted: boolean
  onCommand: (body: Record<string, unknown>) => void
  onReplace?: () => void
  /** perintah ke truk ini masih dikirim: menu dikunci supaya tidak terkirim dobel */
  busy: boolean
}) {
  // field yang ditampilkan saja, supaya kartu tidak render ulang tiap posisi baru
  const st = useUnits((s) => s.units[t.id]?.st) ?? 'offline'
  const act = useUnits((s) => s.units[t.id]?.act)
  const rit = useUnits((s) => s.units[t.id]?.rit)
  const rs = useUnits((s) => s.units[t.id]?.rs)
  const operatorId = useUnits((s) => s.units[t.id]?.operatorId)
  const loggedIn = useUnits((s) => s.units[t.id]?.loggedIn)
  const operator = liveOperator({
    loggedIn,
    operatorId,
    names,
    rosterName: crew === 'A' ? t.crewAName : t.crewBName,
  })
  const badges = truckBadges({ session: t.session, fleetId: t.fleetId, st, rs })
  const out = isOutOfService(st)
  const loaded = useUnits((s) => s.units[t.id]?.ld) ?? false
  // shortcut: produksi = rit x muatan nominal model, ganti ke volume ritase asli kalau sudah dikirim per unit
  const prod = unit && payload ? (rit ?? 0) * payload : null
  const replaceable = st === 'breakdown' && !!t.fleetId && !!onReplace
  const statusText = `${STATUS_LABEL[st]}${
    out
      ? `, ${tr('di luar MF')}`
      : act && (st === 'operating' || st === 'delay')
        ? `, ${ACTIVITY_LABEL[act]}`
        : ''
  }`
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/unit', t.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      className={cn(
        // shrink-0: papan setinggi layar, tanpa ini kartu ikut gepeng (overflow-hidden) dan tidak ada yang di-scroll
        'group relative flex shrink-0 cursor-grab items-stretch overflow-hidden rounded-control border bg-surface-2 active:cursor-grabbing',
        highlighted ? 'border-accent-line' : out ? 'border-st-breakdown/60' : 'border-line',
      )}
    >
      <span aria-hidden className={cn('w-1.5 shrink-0', STATUS_DOT[st])} />
      {/* baris tetap: unit + rit/produksi, operator, muatan + status; baris aksi cuma kalau ada isinya dan boleh turun ke baris kedua */}
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-2.5 py-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="stretch-condensed text-section font-bold text-ink">{t.id}</span>
          <span className="tabular truncate text-label text-ink-2">
            {tr(rit === 1 ? '{0} rit|one' : '{0} rit', rit ?? 0)}
            {prod ? `, ±${fmtNumber(prod)} ${unit}` : ''}
          </span>
        </div>
        <span
          className="truncate text-label text-ink-2"
          title={
            operator.name ? `${operator.name}${operator.scheduled ? ` ${tr('terjadwal')}` : ''}` : undefined
          }
        >
          {operator.name ?? '-'}
          {operator.scheduled && operator.name ? (
            <span className="text-ink-3"> {tr('terjadwal')}</span>
          ) : null}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1">
          <LoadBadge loaded={loaded} />
          <Badge
            tone={STATUS_TONE[st]}
            icon={out ? Wrench : undefined}
            fixed
            className="min-w-0 py-0"
            title={statusText}
          >
            {statusText}
          </Badge>
        </span>
        {replaceable || order || badges.length ? (
          <span className="flex flex-wrap items-center gap-1">
            {replaceable ? (
              <button
                type="button"
                onClick={onReplace}
                className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-sign border border-st-breakdown/60 px-1.5 text-label text-ink hover:bg-surface-3"
              >
                <Search className="size-3 shrink-0" aria-hidden />
                {tr('Cari pengganti')}
              </button>
            ) : null}
            {order ? (
              <Badge
                tone={ORDER_TONE[order.status] ?? 'neutral'}
                className="min-w-0 py-0"
                title={tr('Perintah: {0}', ORDER_STATUS_LABEL[order.status])}
              >
                {tr('Perintah: {0}', ORDER_STATUS_LABEL[order.status])}
              </Badge>
            ) : null}
            {badges.includes('ready') ? (
              <Badge tone="operating" icon={CircleCheck} className="py-0">
                {tr('Siap')}
              </Badge>
            ) : null}
            {badges.includes('unacknowledged') ? (
              <Badge tone="delay" icon={Clock} className="py-0">
                {tr('Belum diterima')}
              </Badge>
            ) : null}
          </span>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={tr('Perintah untuk {0}', t.id)}
          disabled={busy}
          className="flex w-8 items-center justify-center text-ink-3 hover:bg-surface-3 hover:text-ink"
        >
          <MoreVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>{tr('Kirim perintah ke {0}', t.id)}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => onCommand({ kind: 'standby', reasonCode: 'S06', label: tr('Menunggu perintah') })}
          >
            {tr('Standby, menunggu perintah')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onCommand({ kind: 'resume' })}>
            {tr('Lanjut kerja')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onCommand({ kind: 'refuel' })}>
            {tr('Isi BBM di Fuel Station')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onCommand({ kind: 'go_to_workshop' })}>
            {tr('Ke Workshop')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </article>
  )
}

function OrdersPanel({ orders, loaderOf }: { orders: OrderLite[]; loaderOf: (id: string) => string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const now = siteNow().getTime()
  return (
    <section aria-label={tr('Status perintah')} className="rounded-control border border-line bg-surface-1">
      <header className="border-b border-line px-4 py-2.5">
        <h2 className="text-section font-semibold text-ink">{tr('Status perintah')}</h2>
      </header>
      {orders.length === 0 ? (
        <p className="px-4 py-3 text-dense text-ink-2">
          {tr('Belum ada perintah 2 jam terakhir. Perintah dari papan ini akan tercatat di sini.')}
        </p>
      ) : (
        <table className="w-full text-dense">
          <thead className="text-left text-label text-ink-2">
            <tr className="border-b border-line">
              <th className="px-4 py-2 font-medium">{tr('Waktu')}</th>
              <th className="px-4 py-2 font-medium">Unit</th>
              <th className="px-4 py-2 font-medium">{tr('Perintah')}</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 text-right font-medium">{tr('Respon')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {orders.slice(0, 12).map((o) => {
              const age = (now - new Date(o.createdAt).getTime()) / 1000
              const late = o.status === 'sent' && age > 60
              const resp = o.acknowledgedAt
                ? (new Date(o.acknowledgedAt).getTime() - new Date(o.createdAt).getTime()) / 1000
                : null
              return (
                <tr key={o.id} className={cn(late && 'bg-st-delay/10')}>
                  <td className="tabular px-4 py-2 text-ink-2">{fmtTimeSec(o.createdAt)}</td>
                  <td className="px-4 py-2 font-semibold text-ink">{o.unitId}</td>
                  <td className="px-4 py-2 text-ink">{orderText(o, loaderOf)}</td>
                  <td className="px-4 py-2">
                    <Badge
                      tone={late ? 'delay' : (ORDER_TONE[o.status] ?? 'neutral')}
                      icon={late ? Clock : undefined}
                    >
                      {late ? tr('Belum diterima {0}', fmtDuration(age)) : ORDER_STATUS_LABEL[o.status]}
                    </Badge>
                  </td>
                  <td className="tabular px-4 py-2 text-right text-ink-2">
                    {resp != null ? fmtDuration(resp) : '-'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

function FigRow({
  label,
  before,
  after,
  unit,
  decimals = 0,
}: {
  label: string
  before?: number
  after?: number
  unit?: string
  decimals?: number
}) {
  return (
    <div className="tabular flex items-center justify-between gap-2 text-dense">
      <span className="text-ink-2">{label}</span>
      <span className="flex items-center gap-1.5 text-ink">
        {fmtNumber(before, decimals)} <ArrowRight className="size-3.5 text-ink-3" aria-hidden />{' '}
        <b>{fmtNumber(after, decimals)}</b>
        {unit ? <span className="text-ink-3">{unit}</span> : null}
      </span>
    </div>
  )
}

function MoveDialog({
  move,
  fleets,
  onClose,
  onConfirm,
}: {
  move: { unitId: string; to: string | null } | null
  fleets: Fleet[]
  onClose: () => void
  onConfirm: (m: { unitId: string; to: string | null }) => void
}) {
  const preview = useQuery({
    queryKey: ['dispatch-preview', move?.unitId, move?.to],
    queryFn: () =>
      api<Preview>(`/api/dispatch/preview?unit=${move?.unitId}${move?.to ? `&fleet=${move.to}` : ''}`),
    enabled: !!move,
  })
  const to = fleets.find((f) => f.id === move?.to)
  const from = fleets.find((f) => f.id === preview.data?.from?.fleetId)
  return (
    <Dialog open={!!move} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>
            {tr('Pindahkan {0} ke {1}', move?.unitId, to ? `${to.loaderUnitId}` : tr('tanpa assignment'))}
          </DialogTitle>
          <DialogDescription>
            {to
              ? tr(
                  'Rute baru: {0} ke {1}. Berlaku setelah buang berikutnya.',
                  to.loadName ?? to.loaderUnitId,
                  to.dumpName ?? '-',
                )
              : tr('Truk merapat ke parkir dan standby.')}
          </DialogDescription>
        </DialogHeader>
        {preview.data ? (
          <div className="grid grid-cols-2 gap-4">
            {preview.data.from && from ? (
              <div className="flex flex-col gap-1.5 rounded-control border border-line p-3">
                <p className="text-ui font-semibold text-ink">{from.loaderUnitId}</p>
                <FigRow
                  label="MF"
                  before={preview.data.from.before.mf}
                  after={preview.data.from.after.mf}
                  decimals={2}
                />
                <FigRow
                  label={tr('Antri')}
                  before={preview.data.from.before.queueMin}
                  after={preview.data.from.after.queueMin}
                  unit={tr('mnt')}
                  decimals={1}
                />
                <FigRow
                  label={tr('Produksi')}
                  before={preview.data.from.before.prodPerHour}
                  after={preview.data.from.after.prodPerHour}
                  unit={tr('/jam')}
                />
              </div>
            ) : null}
            {preview.data.to && to ? (
              <div className="flex flex-col gap-1.5 rounded-control border border-line p-3">
                <p className="text-ui font-semibold text-ink">{to.loaderUnitId}</p>
                <FigRow
                  label="MF"
                  before={preview.data.to.before.mf}
                  after={preview.data.to.after.mf}
                  decimals={2}
                />
                <FigRow
                  label={tr('Gantung (kurang truk)')}
                  before={preview.data.to.before.hangMin}
                  after={preview.data.to.after.hangMin}
                  unit={tr('mnt')}
                  decimals={1}
                />
                <FigRow
                  label={tr('Produksi')}
                  before={preview.data.to.before.prodPerHour}
                  after={preview.data.to.after.prodPerHour}
                  unit={tr('/jam')}
                />
              </div>
            ) : null}
          </div>
        ) : (
          <LoadingRows rows={3} />
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tr('Batal')}
          </Button>
          <Button
            onClick={() => {
              if (move) onConfirm(move)
              onClose()
            }}
          >
            {tr('Kirim perintah')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ActivateDialog({
  fleet,
  unassigned,
  onClose,
  onConfirm,
  busy,
}: {
  fleet: Fleet | null
  unassigned: Truck[]
  onClose: () => void
  onConfirm: (ids: string[]) => void
  busy: boolean
}) {
  const [picked, setPicked] = useState<string[]>([])
  // pilihan awal cuma saat dialog dibuka: `unassigned` array baru tiap papan render (KPI 10 detik, status unit),
  // jadi bergantung ke array itu = centang yang dihapus dispatcher balik sendiri
  // biome-ignore lint/correctness/useExhaustiveDependencies: lihat komentar di atas
  useEffect(() => {
    if (fleet)
      setPicked(unassigned.filter((t) => t.modelId === fleet.calibration.truck_model).map((t) => t.id))
  }, [fleet?.id])
  return (
    <Dialog open={!!fleet} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>{tr('Aktifkan {0}', fleet?.name)}</DialogTitle>
          <DialogDescription>
            {tr(
              '{0} mulai {1}, buang ke {2}. Pilih truk dari yang tanpa assignment.',
              fleet?.loaderUnitId,
              fleet?.materialName.toLowerCase(),
              fleet?.dumpName,
            )}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1.5">
          {unassigned.length === 0 ? (
            <li className="text-dense text-ink-2">
              {tr('Tidak ada truk tanpa assignment. Pindahkan truk dari fleet lain lewat papan.')}
            </li>
          ) : null}
          {unassigned.map((t) => (
            <li key={t.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-control border border-line px-3 py-2 text-dense text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={picked.includes(t.id)}
                  onChange={(e) =>
                    setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))
                  }
                />
                <span className="font-semibold">{t.id}</span>
                <span className="text-ink-2">{t.modelId}</span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tr('Batal')}
          </Button>
          <Button
            disabled={busy}
            // truk yang sudah dapat fleet lain sejak dialog dibuka tidak ikut dikirim
            onClick={() => onConfirm(picked.filter((id) => unassigned.some((t) => t.id === id)))}
          >
            <Power /> {tr('Aktifkan fleet')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

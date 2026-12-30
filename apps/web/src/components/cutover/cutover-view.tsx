'use client'

import { fmtDateTime, fmtDuration, fmtNumber, fmtQty, fmtTime, fmtWeekdayDate } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, Clock, FileSpreadsheet, History, Lock, LockOpen, Pencil, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/live/status-badge'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { SearchSelect } from '@/components/ui/search-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { actionLabel } from '@/lib/activity'
import { ApiError, api } from '@/lib/api'
import {
  type Correction,
  type CutoverData,
  type CutoverSession,
  historyRows,
  type LoginRow,
  loginRows,
  type ShiftOption,
  type StateInterval,
  stateSource,
  type UnitRow,
  unitRows,
  volumeText,
} from '@/lib/cutover'
import { tr } from '@/lib/i18n'
import { useDelayCodes, useGeofences, useOperators } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { useSitePath } from '@/lib/site-router'
import { CLASS_LABEL, STATUS_LABEL } from '@/lib/status'
import { FuelDialog, SessionHmDialog, StateDialog } from './correction-dialogs'
import { type Column, ListTable } from './list-table'
import { ReasonDialog } from './reason-dialog'
import { TripsTable } from './trips-table'

const shiftId = (s: Pick<ShiftOption, 'shiftDate' | 'shiftCode'>) => `${s.shiftDate}:${s.shiftCode}`
const shiftQuery = (s: Pick<ShiftOption, 'shiftDate' | 'shiftCode'>) =>
  `shiftDate=${s.shiftDate}&shiftCode=${s.shiftCode}`
const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Coba lagi sebentar.'))

export function CutoverView() {
  const path = useSitePath()
  const [picked, setPicked] = useState('')
  const shifts = useQuery({
    queryKey: ['cutover', 'shifts'],
    queryFn: () => api<{ shifts: ShiftOption[]; canReopen: boolean }>('/api/cutover/shifts'),
    refetchInterval: 60_000,
  })
  const list = shifts.data?.shifts ?? []
  // awal: shift terakhir yang sudah selesai, itu yang dirapikan lalu ditutup. Disimpan, supaya pergantian shift
  // tidak memindahkan orang yang sedang mengoreksi ke shift lain
  const first = list.find((s) => s.ended) ?? list[0]
  if (!picked && first) setPicked(shiftId(first))
  const shift = list.find((s) => shiftId(s) === picked) ?? first

  return (
    <PageBody className="gap-4">
      <PageHeader
        title={tr('Koreksi & tutup shift')}
        description={tr('Betulkan data satu shift, lalu tutup shiftnya supaya angkanya terkunci.')}
        actions={
          shift ? (
            <Button asChild variant="outline">
              <a href={path(`/api/cutover?${shiftQuery(shift)}&format=xlsx`)} download>
                <FileSpreadsheet aria-hidden /> Export Excel
              </a>
            </Button>
          ) : null
        }
      />
      {shifts.isPending ? (
        <LoadingRows rows={8} />
      ) : !shift ? (
        <ErrorState
          title={tr('Daftar shift gagal dimuat')}
          message={errText(shifts.error)}
          onRetry={() => void shifts.refetch()}
        />
      ) : (
        <>
          <ShiftBar
            shift={shift}
            shifts={list}
            onPick={setPicked}
            canReopen={shifts.data?.canReopen ?? false}
          />
          <ShiftData key={shiftId(shift)} shift={shift} />
        </>
      )}
    </PageBody>
  )
}

function useOverview(shift: ShiftOption) {
  return useQuery({
    queryKey: ['cutover', 'overview', shiftId(shift)],
    queryFn: () => api<CutoverData>(`/api/cutover?${shiftQuery(shift)}`),
    // shift berjalan bertambah terus, shift yang sudah selesai cuma berubah lewat koreksi (SSE `cutover`)
    refetchInterval: shift.ended ? false : 60_000,
  })
}

function ShiftBar({
  shift,
  shifts,
  onPick,
  canReopen,
}: {
  shift: ShiftOption
  shifts: ShiftOption[]
  onPick: (id: string) => void
  canReopen: boolean
}) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const suspects = useOverview(shift).data?.trips.filter(
    (t) => t.status === 'suspect' && t.suspectReason !== 'voided',
  ).length
  const [reopening, setReopening] = useState(false)
  const key = { shiftDate: shift.shiftDate, shiftCode: shift.shiftCode }
  const refresh = () => qc.invalidateQueries({ queryKey: ['cutover'] })

  const close = () =>
    confirm({
      title: tr('Tutup {0}?', shiftLabel(shift)),
      message: (
        <>
          {suspects ? (
            <span className="mb-2 block text-st-delay">
              {tr('Masih ada {0} ritase yang perlu dicek dan belum dihitung.', fmtNumber(suspects))}
            </span>
          ) : null}
          {tr('Data shift ini tidak bisa diubah lagi. Hanya admin yang bisa membukanya.')}
        </>
      ),
      confirmLabel: tr('Tutup shift'),
      onConfirm: async () => {
        try {
          await api('/api/cutover/close', { method: 'POST', json: key })
          toast.success(tr('Shift ditutup'))
          await refresh()
        } catch (e) {
          toast.error(errText(e))
          throw e
        }
      },
    })

  return (
    <div className="flex flex-wrap items-center gap-3">
      <SearchSelect
        aria-label={tr('Shift')}
        className="w-80"
        value={shiftId(shift)}
        onChange={onPick}
        options={shifts.map((s) => ({
          value: shiftId(s),
          label: s.closedAt ? tr('{0} (ditutup)', shiftLabel(s)) : shiftLabel(s),
        }))}
      />
      <p className="flex items-center gap-2 text-dense text-ink-2">
        {shift.closedAt ? (
          <>
            <Lock className="size-4 text-ink" aria-hidden />
            {tr('Ditutup {0} oleh {1}', fmtDateTime(shift.closedAt), shift.closedBy ?? '-')}
          </>
        ) : shift.ended ? (
          <>
            <LockOpen className="size-4" aria-hidden />
            {tr('Selesai, belum ditutup')}
          </>
        ) : (
          <>
            <Clock className="size-4" aria-hidden />
            {tr('Masih berjalan sampai {0}', fmtTime(shift.end))}
          </>
        )}
      </p>
      {readOnly ? null : (
        <div className="ml-auto flex items-center gap-3">
          {shift.closedAt ? (
            canReopen ? (
              <Button variant="outline" onClick={() => setReopening(true)}>
                <LockOpen aria-hidden /> {tr('Buka lagi')}
              </Button>
            ) : (
              <span className="text-dense text-ink-3">{tr('Minta admin untuk membukanya lagi')}</span>
            )
          ) : (
            <Button
              disabled={!shift.ended}
              title={shift.ended ? undefined : tr('Bisa ditutup setelah jam shift selesai')}
              onClick={() => void close()}
            >
              <Lock aria-hidden /> {tr('Tutup shift')}
            </Button>
          )}
        </div>
      )}
      {reopening ? (
        <ReasonDialog
          title={tr('Buka lagi {0}?', shiftLabel(shift))}
          description={tr('Data shift ini bisa diubah lagi sampai ditutup ulang.')}
          submitLabel={tr('Buka lagi')}
          onClose={() => setReopening(false)}
          onSubmit={async (reason) => {
            await api('/api/cutover/reopen', { method: 'POST', json: { ...key, reason } })
            await refresh()
            return tr('Shift dibuka lagi')
          }}
        />
      ) : null}
    </div>
  )
}

/** `Jumat 25 Des, Shift siang` */
const shiftLabel = (s: ShiftOption) => `${fmtWeekdayDate(s.shiftDate)}, ${tr(s.name)}`

function ShiftData({ shift }: { shift: ShiftOption }) {
  const q = useOverview(shift)
  const canEdit = !useReadOnly() && !shift.closedAt
  const [tab, setTab] = useState('units')
  const [unit, setUnit] = useState('')
  const d = q.data
  const units = useMemo(() => (d ? unitRows(d) : []), [d])
  const logins = useMemo(() => (d ? loginRows(d) : []), [d])
  if (q.isPending) return <LoadingRows rows={8} />
  if (!d)
    return (
      <ErrorState
        title={tr('Data shift gagal dimuat')}
        message={errText(q.error)}
        onRetry={() => void q.refetch()}
      />
    )
  const go = (to: string, unitId: string) => {
    setUnit(unitId)
    setTab(to)
  }
  const counted = d.trips.filter((t) => t.status !== 'suspect').length
  const waiting = d.trips.filter((t) => t.status === 'suspect' && t.suspectReason !== 'voided').length
  const totals = [
    [tr('Ritase'), fmtNumber(counted)],
    [tr('Perlu dicek'), fmtNumber(waiting)],
    [tr('Produksi'), volumeText(d.trips)],
    [
      'Fuel',
      fmtQty(
        units.reduce((a, u) => a + u.fuelL, 0),
        'L',
      ),
    ],
  ]
  const tabs = [
    ['units', tr('Per unit')],
    ['logins', tr('Ritase per login')],
    ['trips', tr('Semua ritase')],
    ['states', tr('Riwayat status')],
    ['history', tr('Riwayat koreksi')],
  ]
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {totals.map(([label, value]) => (
          <div key={label} className="rounded-control border border-line bg-surface-1 px-4 py-3">
            <dt className="text-label text-ink-2">{label}</dt>
            <dd className="stretch-condensed tabular text-section font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <div className="overflow-x-auto">
          <TabsList variant="line" className="h-10 w-full justify-start border-b border-line">
            {tabs.map(([value, label]) => (
              <TabsTrigger key={value} value={value ?? ''} className="flex-none px-3">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="units">
          <UnitsTab shift={shift} rows={units} canEdit={canEdit} go={go} />
        </TabsContent>
        <TabsContent value="logins">
          <LoginsTab shift={shift} rows={logins} canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="trips">
          <TripsTable key={unit} shift={shift} trips={d.trips} initialUnit={unit} canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="states">
          <StatesTab shift={shift} units={units} unitId={unit} onUnit={setUnit} canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab rows={d.history} />
        </TabsContent>
      </Tabs>
    </>
  )
}

function UnitsTab({
  shift,
  rows,
  canEdit,
  go,
}: {
  shift: ShiftOption
  rows: UnitRow[]
  canEdit: boolean
  go: (tab: string, unitId: string) => void
}) {
  const [fuel, setFuel] = useState<UnitRow | null>(null)
  const columns: Column<UnitRow>[] = [
    {
      key: 'unitId',
      label: tr('Unit'),
      cell: (u) => (
        <>
          <span className="block font-semibold">{u.unitId}</span>
          <span className="block text-label text-ink-3">{CLASS_LABEL[u.cls] ?? u.cls}</span>
        </>
      ),
    },
    {
      key: 'ritase',
      label: tr('Ritase'),
      numeric: true,
      cell: (u) => (isHauler(u.cls) ? fmtNumber(u.ritase) : '-'),
    },
    {
      key: 'suspect',
      label: tr('Tidak dihitung'),
      numeric: true,
      cell: (u) => (u.suspect ? <span className="text-st-delay">{fmtNumber(u.suspect)}</span> : '-'),
    },
    { key: 'volume', label: tr('Produksi'), numeric: true, cell: (u) => u.volumeText },
    {
      key: 'fuelL',
      label: 'Fuel',
      numeric: true,
      cell: (u) => (
        <span className="inline-flex items-center gap-1.5">
          {fmtQty(u.fuelL, 'L')}
          {canEdit ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr('Ubah fuel {0}', u.unitId)}
              onClick={() => setFuel(u)}
            >
              <Pencil aria-hidden />
            </Button>
          ) : null}
        </span>
      ),
    },
    { key: 'operatingS', label: tr('Operasi'), numeric: true, cell: (u) => fmtDuration(u.operatingS) },
    { key: 'idleS', label: tr('Standby dan delay'), numeric: true, cell: (u) => fmtDuration(u.idleS) },
    { key: 'breakdownS', label: tr('Breakdown'), numeric: true, cell: (u) => fmtDuration(u.breakdownS) },
  ]
  const classes = [...new Set(rows.map((u) => u.cls))]
  return (
    <>
      <ListTable
        label={tr('Data per unit')}
        rows={rows}
        columns={columns}
        rowKey={(u) => u.unitId}
        search={(u) => [u.unitId, CLASS_LABEL[u.cls]]}
        searchLabel={tr('Cari unit')}
        filters={[
          {
            key: 'cls',
            label: tr('Jenis unit'),
            all: tr('Semua jenis unit'),
            options: classes.map((c) => ({ value: c, label: CLASS_LABEL[c] ?? c })),
            match: (u, v) => u.cls === v,
          },
        ]}
        actions={(u) => (
          <span className="inline-flex gap-1.5">
            {isHauler(u.cls) ? (
              <Button variant="outline" size="sm" onClick={() => go('trips', u.unitId)}>
                {tr('Ritase')}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => go('states', u.unitId)}>
              {tr('Status')}
            </Button>
          </span>
        )}
        empty={{
          icon: ClipboardCheck,
          title: tr('Belum ada unit'),
          description: tr('Tambah unit di Master Data.'),
        }}
      />
      {fuel ? (
        <FuelDialog shift={shift} unitId={fuel.unitId} liters={fuel.fuelL} onClose={() => setFuel(null)} />
      ) : null}
    </>
  )
}

const hm = (v: number | null) => (v == null ? '-' : fmtNumber(v, 1))

function LoginsTab({ shift, rows, canEdit }: { shift: ShiftOption; rows: LoginRow[]; canEdit: boolean }) {
  const [open, setOpen] = useState<CutoverSession | null>(null)
  const columns: Column<LoginRow>[] = [
    {
      key: 'operatorName',
      label: tr('Operator'),
      cell: (r) => (
        <>
          <span className="block font-semibold">{r.operatorName || tr('Tanpa operator')}</span>
          {r.session ? null : (
            <span className="block text-label text-st-delay">{tr('Tidak login di shift ini')}</span>
          )}
        </>
      ),
    },
    { key: 'unitId', label: tr('Unit'), cell: (r) => r.unitId },
    { key: 'loginAt', label: tr('Login'), cell: (r) => (r.loginAt ? fmtTime(r.loginAt) : '-') },
    {
      key: 'logoutAt',
      label: tr('Logout'),
      cell: (r) => (r.logoutAt ? fmtTime(r.logoutAt) : r.session ? tr('Masih login') : '-'),
    },
    { key: 'ritase', label: tr('Ritase'), numeric: true, cell: (r) => fmtNumber(r.ritase) },
    { key: 'volume', label: tr('Produksi'), numeric: true, cell: (r) => r.volumeText },
    { key: 'hmLogin', label: tr('HM awal'), numeric: true, cell: (r) => hm(r.hmLogin) },
    { key: 'hmLogout', label: tr('HM akhir'), numeric: true, cell: (r) => hm(r.hmLogout) },
  ]
  return (
    <>
      <ListTable
        label={tr('Ritase per login')}
        rows={rows}
        columns={columns}
        rowKey={(r) => r.key}
        search={(r) => [r.operatorName, r.unitId]}
        searchLabel={tr('Cari operator atau unit')}
        filters={[
          {
            key: 'login',
            label: tr('Login'),
            all: tr('Semua login'),
            options: [
              { value: 'open', label: tr('Masih login') },
              { value: 'none', label: tr('Tidak login di shift ini') },
            ],
            match: (r, v) => (v === 'none' ? r.session == null : r.session != null && r.logoutAt == null),
          },
        ]}
        actions={
          canEdit
            ? (r) =>
                r.session ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={tr('Ubah HM {0}', r.operatorName)}
                    onClick={() => setOpen(r.session)}
                  >
                    <Pencil aria-hidden /> HM
                  </Button>
                ) : null
            : undefined
        }
        empty={{
          icon: Users,
          title: tr('Belum ada operator yang login'),
          description: tr('Login operator di tablet muncul di sini.'),
        }}
      />
      {open ? <SessionHmDialog shift={shift} session={open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

type StateRow = StateInterval & { seconds: number }

function StatesTab({
  shift,
  units,
  unitId: wanted,
  onUnit,
  canEdit,
}: {
  shift: ShiftOption
  units: UnitRow[]
  unitId: string
  onUnit: (id: string) => void
  canEdit: boolean
}) {
  const unitId = wanted || units[0]?.unitId || ''
  const [open, setOpen] = useState<{ interval?: StateInterval } | null>(null)
  const names = useNames()
  const q = useQuery({
    queryKey: ['cutover', 'states', shiftId(shift), unitId],
    queryFn: () => api<StateInterval[]>(`/api/cutover/states?${shiftQuery(shift)}&unitId=${unitId}`),
    enabled: unitId !== '',
  })
  const rows = useMemo(
    () =>
      (q.data ?? []).map((s): StateRow => {
        const end = s.endedAt ? Date.parse(s.endedAt) : Number.NaN
        return { ...s, seconds: (end - Date.parse(s.startedAt)) / 1000 }
      }),
    [q.data],
  )
  const picker = (
    <SearchSelect
      aria-label={tr('Unit')}
      className="h-8 w-40 text-dense"
      value={unitId}
      onChange={onUnit}
      options={units.map((u) => ({ value: u.unitId, label: u.unitId }))}
    />
  )
  const columns: Column<StateRow>[] = [
    {
      key: 'startedAt',
      label: tr('Mulai'),
      cell: (s) => <span className="tabular">{fmtTime(s.startedAt)}</span>,
    },
    {
      key: 'endedAt',
      label: tr('Selesai'),
      cell: (s) => <span className="tabular">{s.endedAt ? fmtTime(s.endedAt) : tr('Sekarang')}</span>,
    },
    {
      key: 'seconds',
      label: tr('Lama'),
      numeric: true,
      cell: (s) => (s.endedAt ? fmtDuration(s.seconds) : '-'),
    },
    {
      key: 'status',
      label: tr('Status'),
      cell: (s) => (
        <StatusBadge
          status={s.status}
          reason={s.reasonCode ? (names.get(s.reasonCode) ?? s.reasonCode) : null}
        />
      ),
    },
    { key: 'operatorName', label: tr('Operator'), cell: (s) => s.operatorName ?? '-' },
    {
      key: 'source',
      label: tr('Sumber'),
      cell: (s) => stateSource(s.source),
    },
  ]
  if (failed(q))
    return (
      <ErrorState
        title={tr('Riwayat status gagal dimuat')}
        message={errText(q.error)}
        onRetry={() => void q.refetch()}
      />
    )
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <span className="text-dense text-ink-2">{tr('Unit')}</span>
        {picker}
      </div>
      {q.isPending && unitId ? (
        <LoadingRows rows={6} />
      ) : (
        <ListTable
          key={unitId}
          label={tr('Riwayat status {0}', unitId)}
          rows={rows}
          columns={columns}
          rowKey={(s) => s.id}
          search={(s) => [
            STATUS_LABEL[s.status],
            s.reasonCode ? names.get(s.reasonCode) : null,
            s.operatorName,
          ]}
          searchLabel={tr('Cari status atau alasan')}
          filters={[
            {
              key: 'status',
              label: tr('Status'),
              all: tr('Semua status'),
              options: [...new Set(rows.map((s) => s.status))].map((s) => ({
                value: s,
                label: STATUS_LABEL[s],
              })),
              match: (s, v) => s.status === v,
            },
          ]}
          initialSort={{ key: 'startedAt', dir: 'desc' }}
          toolbar={
            canEdit ? (
              <Button size="sm" onClick={() => setOpen({})}>
                <Pencil aria-hidden /> {tr('Ubah rentang jam')}
              </Button>
            ) : null
          }
          actions={
            canEdit
              ? (s) =>
                  s.endedAt ? (
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={tr('Ubah status jam {0}', fmtTime(s.startedAt))}
                      onClick={() => setOpen({ interval: s })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  ) : null
              : undefined
          }
          empty={{
            icon: Clock,
            title: tr('Belum ada catatan status'),
            description: tr('Unit ini tidak mengirim data di shift ini.'),
          }}
        />
      )}
      {open ? (
        <StateDialog shift={shift} unitId={unitId} interval={open.interval} onClose={() => setOpen(null)} />
      ) : null}
    </>
  )
}

/** Nama operator, area, dan alasan untuk id di riwayat koreksi. */
function useNames(): ReadonlyMap<string, string> {
  const operators = useOperators().data
  const areas = useGeofences().data
  const codes = useDelayCodes().data
  return useMemo(
    () =>
      new Map([
        ...(operators ?? []).map((o) => [o.id, o.name] as const),
        ...(areas?.features ?? []).map(
          (f) => [String(f.properties?.id), String(f.properties?.name)] as const,
        ),
        ...(codes ?? []).map((c) => [c.code, c.name] as const),
      ]),
    [operators, areas, codes],
  )
}

function HistoryTab({ rows: raw }: { rows: readonly Correction[] }) {
  const names = useNames()
  const rows = useMemo(() => historyRows(raw, names), [raw, names])
  type Row = (typeof rows)[number]
  const columns: Column<Row>[] = [
    {
      key: 'at',
      label: tr('Waktu'),
      cell: (c) => <span className="tabular whitespace-nowrap">{fmtDateTime(c.at)}</span>,
    },
    { key: 'actor', label: tr('Oleh'), cell: (c) => c.actor },
    { key: 'label', label: tr('Perubahan'), cell: (c) => c.label },
    { key: 'unitId', label: tr('Unit'), cell: (c) => c.unitId ?? '-' },
    { key: 'from', label: tr('Sebelum'), cell: (c) => <span className="text-ink-2">{c.from}</span> },
    { key: 'to', label: tr('Sesudah'), cell: (c) => c.to },
    { key: 'reason', label: tr('Alasan'), cell: (c) => c.reason ?? '-' },
  ]
  return (
    <ListTable
      label={tr('Riwayat koreksi')}
      rows={rows}
      columns={columns}
      rowKey={(c) => c.id}
      search={(c) => [c.actor, c.label, c.unitId, c.from, c.to, c.reason]}
      searchLabel={tr('Cari unit, orang, atau alasan')}
      filters={[
        {
          key: 'action',
          label: tr('Perubahan'),
          all: tr('Semua perubahan'),
          options: [...new Set(rows.map((r) => r.action))].map((a) => ({ value: a, label: actionLabel(a) })),
          match: (c, v) => c.action === v,
        },
      ]}
      initialSort={{ key: 'at', dir: 'desc' }}
      empty={{
        icon: History,
        title: tr('Belum ada koreksi'),
        description: tr('Setiap perubahan data shift tercatat di sini, lengkap dengan nilai lamanya.'),
      }}
    />
  )
}

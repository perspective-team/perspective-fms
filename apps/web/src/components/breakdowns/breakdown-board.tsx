'use client'

import {
  BREAKDOWN_UNCATEGORIZED,
  fmtDuration,
  fmtHmInput,
  fmtNumber,
  fmtTime,
  fmtTimeSec,
  MECHANIC_ASSIGNEES,
  mechanicAssignMode,
  parseHm,
  suggestBreakdownCategory,
  tzLabel,
} from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CheckCircle2,
  Clock,
  Gauge,
  MapPin,
  Plus,
  Radio,
  Repeat,
  Search,
  Sparkles,
  Timer,
  Truck,
  Wrench,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { type ReactNode, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ReplacementSheet } from '@/components/dispatch/replacement-sheet'
import { Badge } from '@/components/live/status-badge'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LabelText } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { etaFromClock, etaParts } from '@/lib/breakdown-eta'
import { localized, tr } from '@/lib/i18n'
import { siteNow, useLive, useUnits, useUnitsField } from '@/lib/live/store'
import { useFleets } from '@/lib/queries'
import { BREAKDOWN_TONE } from '@/lib/status'
import { cn } from '@/lib/utils'
import { BreakdownStats } from './breakdown-stats'

type Status = 'reported' | 'acknowledged' | 'mechanic_dispatched' | 'in_repair' | 'resolved'

type Breakdown = {
  id: number
  unitId: string
  unitModel: string
  operatorName: string | null
  categoryCode: string
  categoryName: string
  mttrMin: [number, number] | null
  description: string | null
  source: string
  status: Status
  locationLabel: string | null
  lon: number | null
  lat: number | null
  reportedAt: string
  acknowledgedAt: string | null
  mechanicDispatchedAt: string | null
  mechanicArrivedAt: string | null
  resolvedAt: string | null
  assignedTo: string | null
  unitClass: string
  replacementUnitId: string | null
  returnFleetId: string | null
  readyEtaAt: string | null
  readyEtaByName: string | null
  hmAtReport: number | null
  hmAtResolve: number | null
  hmSource: 'auto' | 'manual'
  engineSeconds: number | null
}

type Board = { items: Breakdown[]; categories: { code: string; name: string }[]; now: string }

const COLUMNS: { status: Status; title: string; hint: string }[] = localized(
  localized(
    localized([
      { status: 'reported', title: 'Dilaporkan', hint: 'Belum diterima control room' },
      { status: 'acknowledged', title: 'Diterima', hint: 'Siap ditugaskan mekanik' },
      { status: 'mechanic_dispatched', title: 'Mekanik berangkat', hint: 'Menuju lokasi' },
      { status: 'in_repair', title: 'Dalam perbaikan', hint: 'Mekanik di lokasi' },
      { status: 'resolved', title: 'Selesai', hint: '24 jam terakhir' },
    ]),
  ),
)

/** Garis kartu per tahap, sama dengan warna lencana kolom (BREAKDOWN_TONE): merah, oranye, kuning, biru, hijau. */
const STAGE_BORDER: Record<Status, string> = {
  reported: 'border-st-breakdown/50 border-l-st-breakdown',
  acknowledged: 'border-sev-serious/50 border-l-sev-serious',
  mechanic_dispatched: 'border-st-delay/50 border-l-st-delay',
  in_repair: 'border-info/50 border-l-info',
  resolved: 'border-st-operating/40 border-l-st-operating',
}

const SOURCE: Record<string, string> = localized(
  localized(
    localized({
      tablet: 'Tablet',
      dispatcher: 'Dispatcher',
      telematics: 'Telematika',
      backfill: 'Histori',
    }),
  ),
)

function useTick(ms: number) {
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

const searchText = (b: Breakdown) =>
  [
    b.unitId,
    b.unitModel,
    b.categoryName,
    b.locationLabel,
    b.operatorName,
    b.assignedTo,
    b.description,
  ] as const

/** waktu urut kartu: selesai pakai jam selesai, lainnya jam lapor */
const sortTime = (b: Breakdown) => new Date(b.resolvedAt ?? b.reportedAt).getTime()

export function BreakdownBoard() {
  const qc = useQueryClient()
  useTick(1000)
  const board = useQuery({
    queryKey: ['breakdowns'],
    queryFn: () => api<Board>('/api/breakdowns'),
    refetchInterval: 30_000,
  })
  const [reportOpen, setReportOpen] = useState(false)
  const [replaceFor, setReplaceFor] = useState<string | null>(null)
  const [etaFor, setEtaFor] = useState<Breakdown | null>(null)
  const [hmFor, setHmFor] = useState<Breakdown | null>(null)
  const fleets = useFleets()

  const sendBack = useMutation({
    // truk: perintah pindah fleet biasa; excavator: alat muat fleet dikembalikan langsung
    mutationFn: (v: { unitId: string; fleetId: string; breakdownId: number; loader: boolean }) =>
      v.loader
        ? api('/api/dispatch/replace/return', { method: 'POST', json: { breakdownId: v.breakdownId } })
        : api('/api/dispatch/orders', {
            method: 'POST',
            json: { unitId: v.unitId, kind: 'assign_fleet', fleetId: v.fleetId },
          }),
    onSuccess: (_d, v) => {
      toast.success(
        v.loader
          ? tr(
              '{0} kembali jadi alat muat {1}',
              v.unitId,
              fleets.data?.find((f) => f.id === v.fleetId)?.name ?? v.fleetId,
            )
          : tr('Perintah terkirim ke {0}', v.unitId),
      )
      for (const k of ['breakdowns', 'dispatch', 'fleets', 'fleet-setting'])
        void qc.invalidateQueries({ queryKey: [k] })
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : tr('Perintah belum terkirim. Coba lagi.')),
  })

  useEffect(() => {
    const on = () => void qc.invalidateQueries({ queryKey: ['breakdowns'] })
    window.addEventListener('fms:breakdown', on)
    return () => window.removeEventListener('fms:breakdown', on)
  }, [qc])

  const update = useMutation({
    mutationFn: (v: { id: number; body: Record<string, unknown> }) =>
      api(`/api/breakdowns/${v.id}`, { method: 'PATCH', json: v.body }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['breakdowns'] })
      const a = v.body.action
      toast.success(
        a === 'dispatch'
          ? tr('{0} berangkat ke lokasi', v.body.assignee)
          : a === 'resolve'
            ? tr('Breakdown selesai, unit kembali beroperasi')
            : a === 'start_repair'
              ? tr('Perbaikan dimulai')
              : a === 'set_eta'
                ? tr('Estimasi ready disimpan')
                : a === 'set_category'
                  ? tr('Kategori breakdown disimpan')
                  : a === 'set_hm'
                    ? tr('HM breakdown disimpan')
                    : tr('Laporan diterima'),
      )
      if (a === 'set_eta') setEtaFor(null)
      if (a === 'set_hm') setHmFor(null)
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal memperbarui. Coba lagi.')),
  })

  const resolve = (b: Breakdown) => {
    const hm = useUnits.getState().units[b.unitId]?.hm
    void confirm({
      title: tr('Selesaikan breakdown {0}?', b.unitId),
      message: [
        tr('Unit kembali beroperasi dan operator diminta login ulang lalu P2H.'),
        hm != null
          ? tr('HM selesai diambil otomatis dari HM live unit (sekarang {0}).', fmtNumber(hm, 1))
          : tr('HM selesai diambil otomatis dari HM live unit saat diselesaikan.'),
      ].join(' '),
      confirmLabel: tr('Selesaikan'),
      onConfirm: () => update.mutateAsync({ id: b.id, body: { action: 'resolve' } }),
    })
  }

  const now = siteNow().getTime()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const shown = (board.data?.items ?? []).filter(
    (b) => (cat === 'all' || b.categoryCode === cat) && matchesQuery(q, ...searchText(b)),
  )
  const filtered = q.trim() !== '' || cat !== 'all'

  return (
    <PageBody>
      <PageHeader
        title="Breakdown & Maintenance"
        description={tr(
          'Laporan breakdown dari tablet operator. Terima, tugaskan mekanik, pantau sampai unit kembali beroperasi.',
        )}
        actions={
          <Button onClick={() => setReportOpen(true)}>
            <Plus /> {tr('Lapor breakdown')}
          </Button>
        }
      />
      {board.isPending ? (
        <LoadingRows rows={6} />
      ) : board.isError ? (
        <ErrorState message={board.error.message} onRetry={() => void board.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-dense text-ink-2">
              {tr('Kategori')}
              <select
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                className="h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
              >
                <option value="all">{tr('Semua kategori')}</option>
                {board.data.categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder={tr('Cari unit, lokasi, operator, atau mekanik')}
              className="ml-auto"
            />
          </div>
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {COLUMNS.map((col) => (
              <Column
                key={col.status}
                col={col}
                items={shown.filter((b) => b.status === col.status)}
                filtered={filtered}
              >
                {(b) => (
                  <Card
                    key={b.id}
                    b={b}
                    now={now}
                    busy={update.isPending}
                    onAction={(body) => update.mutate({ id: b.id, body })}
                    onResolve={() => resolve(b)}
                    onReplace={() => setReplaceFor(b.unitId)}
                    onEta={() => setEtaFor(b)}
                    onHm={() => setHmFor(b)}
                    returnFleet={
                      b.status === 'resolved' && b.returnFleetId
                        ? (fleets.data?.find((f) => f.id === b.returnFleetId && f.isActive) ?? null)
                        : null
                    }
                    onReturn={(fleetId) =>
                      sendBack.mutate({
                        unitId: b.unitId,
                        fleetId,
                        breakdownId: b.id,
                        loader: b.unitClass === 'excavator',
                      })
                    }
                    returning={sendBack.isPending}
                    categories={board.data.categories}
                  />
                )}
              </Column>
            ))}
          </div>
        </>
      )}
      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        categories={board.data?.categories ?? []}
      />
      <ReplacementSheet unitId={replaceFor} onClose={() => setReplaceFor(null)} />
      <EtaDialog
        b={etaFor}
        busy={update.isPending}
        onClose={() => setEtaFor(null)}
        onSave={(etaAt) => etaFor && update.mutate({ id: etaFor.id, body: { action: 'set_eta', etaAt } })}
      />
      <HmDialog
        b={hmFor}
        busy={update.isPending}
        onClose={() => setHmFor(null)}
        onSave={(body) => hmFor && update.mutate({ id: hmFor.id, body: { action: 'set_hm', ...body } })}
      />
      <BreakdownStats />
    </PageBody>
  )
}

/** Satu kolom tahap: lencana + jumlah, cari di kolom (ikon yang membuka kotak cari), urut waktu terbaru/terlama. */
function Column({
  col,
  items,
  filtered,
  children,
}: {
  col: (typeof COLUMNS)[number]
  items: Breakdown[]
  filtered: boolean
  children: (b: Breakdown) => ReactNode
}) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [q, setQ] = useState('')
  const [oldest, setOldest] = useState(false)
  const list = items
    .filter((b) => matchesQuery(q, ...searchText(b)))
    .sort((a, b) => (oldest ? sortTime(a) - sortTime(b) : sortTime(b) - sortTime(a)))
  const closeSearch = () => {
    setQ('')
    setSearchOpen(false)
  }
  return (
    <section
      aria-label={col.title}
      className="flex min-h-[420px] min-w-0 flex-col self-stretch rounded-control border border-line bg-surface-1"
    >
      <header className="flex flex-col gap-2 border-b border-line px-3 py-2.5">
        {/* judul tidak dipotong: di kolom sempit tombol cari/urut turun ke baris kedua */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <h2 className="flex shrink-0 items-center gap-1.5">
            <Badge tone={BREAKDOWN_TONE[col.status] ?? 'neutral'} className="text-dense font-semibold">
              {col.title}
            </Badge>
            <span className="tabular text-dense text-ink-2">{list.length}</span>
          </h2>
          <span className="ml-auto flex">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={tr('Cari di kolom {0}', col.title)}
              aria-expanded={searchOpen}
              onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
              className={cn(searchOpen && 'bg-surface-3 text-ink')}
            >
              <Search />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={oldest ? tr('Urutan: terlama dulu') : tr('Urutan: terbaru dulu')}
              title={oldest ? tr('Urutan: terlama dulu') : tr('Urutan: terbaru dulu')}
              onClick={() => setOldest((o) => !o)}
            >
              {oldest ? <ArrowUpNarrowWide /> : <ArrowDownWideNarrow />}
            </Button>
          </span>
        </div>
        {searchOpen ? (
          <div className="relative">
            <input
              type="search"
              // biome-ignore lint/a11y/noAutofocus: kotak cari baru dibuka lewat tombol, fokus langsung ke sini
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && closeSearch()}
              placeholder={tr('Cari di kolom ini')}
              aria-label={tr('Cari di kolom {0}', col.title)}
              className="h-8 w-full rounded-control border border-line bg-surface-2 pr-8 pl-2.5 text-dense text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="button"
              onClick={closeSearch}
              aria-label={tr('Tutup pencarian')}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ) : null}
      </header>
      <div className="flex flex-1 flex-col gap-2 p-2">
        {list.length === 0 ? (
          <p className="px-1 py-2 text-label text-ink-3">
            {filtered || q.trim() !== ''
              ? tr('Tidak ada yang cocok dengan filter.')
              : col.status === 'reported'
                ? tr('Belum ada breakdown baru. Laporan dari tablet operator akan muncul di sini.')
                : col.hint}
          </p>
        ) : (
          list.map(children)
        )}
      </div>
    </section>
  )
}

/** Baris info berlabel di kartu: ikon + label kiri, isi kanan. */
function Row({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <>
      <dt className="flex items-center gap-1.5 text-label whitespace-nowrap text-ink-3">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {label}
      </dt>
      <dd className="mb-1 min-w-0 pl-5 text-dense break-words text-ink @[18rem]:mb-0 @[18rem]:pl-0">
        {children}
      </dd>
    </>
  )
}

function Card({
  b,
  now,
  busy,
  onAction,
  onResolve,
  onReplace,
  onEta,
  onHm,
  returnFleet,
  onReturn,
  returning,
  categories,
}: {
  b: Breakdown
  categories: Board['categories']
  now: number
  busy: boolean
  onAction: (body: Record<string, unknown>) => void
  onResolve: () => void
  onReplace: () => void
  onEta: () => void
  onHm: () => void
  returnFleet: { id: string; name: string } | null
  onReturn: (fleetId: string) => void
  returning: boolean
}) {
  const canReplace =
    b.status !== 'resolved' &&
    !b.replacementUnitId &&
    (b.unitClass === 'dump_truck' || b.unitClass === 'excavator')
  const end = b.resolvedAt ? new Date(b.resolvedAt).getTime() : now
  const dur = (end - new Date(b.reportedAt).getTime()) / 1000
  const mechanic = useUnits((s) => (b.assignedTo ? s.units[b.assignedTo] : undefined))
  const assignMode = mechanicAssignMode(b.status)
  const others = MECHANIC_ASSIGNEES.filter((a) => a.id !== b.assignedTo)
  const [assignee, setAssignee] = useState<string>(MECHANIC_ASSIGNEES[0].id)
  const [reassigning, setReassigning] = useState(false)
  const pick = others.some((a) => a.id === assignee) ? assignee : (others[0]?.id ?? '')
  // laporan tablet masuk tanpa kategori (B09 Lainnya): saran kategori dari teks operator, dispatcher memastikan
  const uncategorized = b.categoryCode === BREAKDOWN_UNCATEGORIZED
  const suggested = uncategorized ? suggestBreakdownCategory(b.description) : null
  const suggestedName = categories.find((c) => c.code === suggested)?.name
  const active = b.status !== 'resolved'
  const showAssign = assignMode === 'assign' || (assignMode === 'reassign' && reassigning)

  return (
    <article
      className={cn(
        '@container flex flex-col rounded-control border border-l-4 bg-surface-2',
        STAGE_BORDER[b.status],
      )}
    >
      <header className="flex items-start gap-2 px-3 pt-2.5 pb-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <Link
            href={`/live?unit=${b.unitId}`}
            onClick={() => useLive.getState().select(b.unitId)}
            className="stretch-condensed text-section font-semibold text-ink hover:underline"
          >
            {b.unitId}
          </Link>
          <span className="truncate text-label text-ink-2">{b.unitModel}</span>
        </div>
        <span
          title={active ? tr('Lama breakdown sejauh ini') : tr('Total lama breakdown')}
          className="tabular inline-flex shrink-0 items-center gap-1 rounded-sign border border-line bg-surface-1 px-1.5 py-0.5 text-label text-ink"
        >
          <Clock className="size-3.5 text-ink-3" aria-hidden />
          {fmtDuration(dur)}
        </span>
      </header>

      <div className="flex flex-col gap-2.5 px-3 pb-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Wrench className="size-4 shrink-0 text-ink-3" aria-hidden />
            <select
              aria-label={tr('Kategori')}
              value={b.categoryCode}
              disabled={busy}
              onChange={(e) => onAction({ action: 'set_category', categoryCode: e.target.value })}
              className={cn(
                'h-8 min-w-[7rem] flex-1 rounded-control border bg-surface-1 px-1.5 text-dense text-ink',
                uncategorized ? 'border-accent-line' : 'border-line',
              )}
            >
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            {suggested && suggestedName ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onAction({ action: 'set_category', categoryCode: suggested })}
                aria-label={tr('Pakai saran kategori {0}', suggestedName)}
                title={tr('Saran dari teks laporan operator, klik untuk memakai')}
                className="inline-flex h-8 max-w-full items-center gap-1 rounded-control border border-accent-line/60 bg-accent/10 px-2 text-label text-ink hover:bg-accent/20"
              >
                <Sparkles className="size-3.5 shrink-0 text-accent-text" aria-hidden />
                <span className="truncate">{tr('Saran: {0}', suggestedName)}</span>
              </button>
            ) : null}
          </div>
          {uncategorized ? (
            <span className="text-label text-accent-text">
              {tr('Belum dikategorikan, pilih kategori setelah cek mekanik')}
            </span>
          ) : null}
        </div>

        {b.description ? (
          <blockquote className="rounded-sign border-l-2 border-line bg-surface-1 px-2.5 py-1.5 text-dense whitespace-pre-line text-ink-2 italic">
            {b.description}
          </blockquote>
        ) : null}

        {/* kartu sempit (kolom 1280 px): label di atas isi; kartu lebar: label kiri, isi kanan */}
        <dl className="grid grid-cols-1 items-baseline gap-x-2.5 gap-y-0.5 @[18rem]:grid-cols-[auto_minmax(0,1fr)] @[18rem]:gap-y-1.5">
          <Row icon={MapPin} label={tr('Lokasi')}>
            {active ? (
              <Link
                href={`/live?unit=${b.unitId}`}
                onClick={() => useLive.getState().select(b.unitId)}
                title={tr('Lihat di Peta Live')}
                className="text-accent-text underline-offset-2 hover:underline"
              >
                {b.locationLabel ?? tr('Lihat di peta')}
              </Link>
            ) : (
              (b.locationLabel ?? tr('Lokasi belum diketahui'))
            )}
            {b.lat !== null && b.lon !== null ? (
              <span className="tabular block text-label text-ink-3">
                {b.lat.toFixed(5)}, {b.lon.toFixed(5)}
              </span>
            ) : null}
          </Row>
          <Row icon={Radio} label={tr('Lapor')}>
            <span className="tabular">
              {SOURCE[b.source] ?? b.source} {fmtTimeSec(b.reportedAt)}
            </span>
            {b.operatorName ? <span className="block text-label text-ink-2">{b.operatorName}</span> : null}
          </Row>
          <Row icon={Gauge} label={tr('HM lapor')}>
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="tabular">
                {b.hmAtReport != null ? fmtNumber(b.hmAtReport, 1) : tr('Belum ada')}
              </span>
              {b.hmSource === 'manual' ? <span className="text-label text-ink-3">{tr('manual')}</span> : null}
              <button
                type="button"
                onClick={onHm}
                disabled={busy}
                className="text-label text-ink-2 underline underline-offset-2 hover:text-ink"
              >
                {b.hmAtReport != null ? tr('Ubah HM') : tr('Isi HM')}
              </button>
            </span>
          </Row>
          {b.status === 'resolved' ? (
            <Row icon={Gauge} label={tr('HM selesai')}>
              <span className="tabular">
                {b.hmAtResolve != null ? fmtNumber(b.hmAtResolve, 1) : tr('Belum ada')}
              </span>
            </Row>
          ) : null}
          {b.engineSeconds != null && (b.status === 'in_repair' || b.status === 'resolved') ? (
            <Row icon={Timer} label={tr('Mesin hidup')}>
              <span className="tabular">{fmtDuration(b.engineSeconds)}</span>
            </Row>
          ) : null}
          {b.assignedTo ? (
            <Row icon={Truck} label={tr('Mekanik')}>
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span>{b.assignedTo}</span>
                {assignMode === 'reassign' && !reassigning ? (
                  <button
                    type="button"
                    onClick={() => setReassigning(true)}
                    className="text-label text-ink-2 underline underline-offset-2 hover:text-ink"
                  >
                    {tr('Ganti mekanik')}
                  </button>
                ) : null}
              </span>
              {mechanic && b.status === 'mechanic_dispatched' ? (
                <span className="tabular block text-label text-ink-2">
                  {tr('{0} km/jam, {1}', mechanic.spd, mechanic.loc ?? '')}
                </span>
              ) : null}
            </Row>
          ) : null}
          {active && (b.readyEtaAt || b.mttrMin) ? (
            <Row icon={CheckCircle2} label={tr('Ready')}>
              {b.readyEtaAt ? (
                <>
                  <span className="tabular">{etaText(b.readyEtaAt, now)}</span>
                  {b.readyEtaByName ? (
                    <span className="block text-label text-ink-3">{tr('diubah {0}', b.readyEtaByName)}</span>
                  ) : null}
                </>
              ) : b.mttrMin ? (
                <span className="text-ink-2">
                  {tr('Perkiraan {0} sampai {1} mnt', b.mttrMin[0], b.mttrMin[1])}
                </span>
              ) : null}
            </Row>
          ) : null}
          {b.replacementUnitId ? (
            <Row icon={Repeat} label={tr('Pengganti')}>
              {tr('Diganti {0}', b.replacementUnitId)}
            </Row>
          ) : null}
        </dl>
      </div>

      {active || returnFleet ? (
        <footer className="flex flex-col gap-1.5 border-t border-line-subtle p-2">
          {showAssign ? (
            <div className="flex gap-1.5">
              <select
                aria-label={tr('Mekanik')}
                value={pick}
                onChange={(e) => setAssignee(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-control border border-line bg-surface-1 px-1.5 text-dense text-ink"
              >
                {others.map((a) => (
                  <option key={a.id} value={a.id}>
                    {tr(a.label)}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                disabled={busy || !pick}
                onClick={() => {
                  onAction({ action: 'dispatch', assignee: pick })
                  setReassigning(false)
                }}
              >
                {assignMode === 'reassign' ? tr('Ganti') : tr('Tugaskan')}
              </Button>
              {assignMode === 'reassign' ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tr('Batal ganti mekanik')}
                  onClick={() => setReassigning(false)}
                >
                  <X />
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {b.status === 'reported' ? (
              <Button
                size="sm"
                className="min-w-[8rem] flex-1"
                disabled={busy}
                onClick={() => onAction({ action: 'acknowledge' })}
              >
                {tr('Terima laporan')}
              </Button>
            ) : null}
            {b.status === 'mechanic_dispatched' ? (
              <Button
                size="sm"
                className="min-w-[8rem] flex-1"
                disabled={busy}
                onClick={() => onAction({ action: 'start_repair' })}
              >
                <Wrench /> {tr('Mulai perbaikan')}
              </Button>
            ) : null}
            {b.status === 'in_repair' ? (
              <Button size="sm" className="min-w-[8rem] flex-1" disabled={busy} onClick={onResolve}>
                <CheckCircle2 /> {tr('Selesaikan')}
              </Button>
            ) : null}
            {returnFleet ? (
              <Button
                size="sm"
                className="h-auto min-h-8 max-w-full flex-1 whitespace-normal py-1 text-left"
                disabled={returning}
                onClick={() => onReturn(returnFleet.id)}
              >
                {tr('Kembalikan {0} ke {1}', b.unitId, returnFleet.name)}
              </Button>
            ) : null}
            {b.status === 'acknowledged' || b.status === 'mechanic_dispatched' ? (
              <Button size="sm" variant="outline" className="grow" disabled={busy} onClick={onResolve}>
                <CheckCircle2 /> {tr('Selesaikan')}
              </Button>
            ) : null}
            {active && b.status !== 'reported' ? (
              <Button size="sm" variant="outline" className="grow" onClick={onEta}>
                <Timer /> {b.readyEtaAt ? tr('Ubah estimasi') : tr('Isi estimasi ready')}
              </Button>
            ) : null}
            {canReplace ? (
              <Button size="sm" variant="outline" className="grow" onClick={onReplace}>
                <Repeat /> {tr('Cari pengganti')}
              </Button>
            ) : null}
          </div>
        </footer>
      ) : null}
    </article>
  )
}

/** "14.30", "besok 06.00", atau "12 Nov 06.00" (WITA) */
function etaText(eta: string, now: number): string {
  const p = etaParts(eta, new Date(now))
  return p.day === 'tomorrow' ? tr('besok {0}', p.text) : p.text
}

const ETA_QUICK_MIN = [30, 60, 120, 240]

/** Isi / ubah estimasi unit ready: jam (zona tampilan, jam yang sudah lewat = besok) atau durasi dari sekarang. */
function EtaDialog({
  b,
  busy,
  onClose,
  onSave,
}: {
  b: Breakdown | null
  busy: boolean
  onClose: () => void
  onSave: (etaAt: string) => void
}) {
  const [clock, setClock] = useState('')
  useEffect(() => {
    if (b) setClock(b.readyEtaAt ? fmtTime(b.readyEtaAt).replace('.', ':') : '')
  }, [b])
  const now = siteNow()
  const eta = etaFromClock(clock, now)
  return (
    <Dialog open={b !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>{tr('Estimasi unit ready {0}', b?.unitId ?? '')}</DialogTitle>
          <DialogDescription>
            {tr('Isi setelah dapat info dari mekanik. Jam yang sudah lewat hari ini dianggap besok.')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-dense text-ink-2">
            <LabelText required>{tr('Jam ready ({0})', tzLabel())}</LabelText>
            <input
              type="time"
              required
              value={clock}
              onChange={(e) => setClock(e.target.value)}
              className="tabular h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
            />
          </label>
          <div className="flex flex-wrap items-center gap-1.5 text-dense text-ink-2">
            <span>{tr('Atau dari sekarang')}</span>
            {ETA_QUICK_MIN.map((m) => (
              <Button
                key={m}
                size="sm"
                variant="outline"
                onClick={() => setClock(fmtTime(new Date(now.getTime() + m * 60_000)).replace('.', ':'))}
              >
                {m < 60 ? tr('{0} mnt', m) : tr('{0} jam', m / 60)}
              </Button>
            ))}
          </div>
          <p aria-live="polite" className="text-dense text-ink">
            {eta
              ? tr(
                  'Unit ready {0}, {1} lagi',
                  etaText(eta.toISOString(), now.getTime()),
                  fmtDuration((eta.getTime() - now.getTime()) / 1000),
                )
              : tr('Pilih jam ready dulu.')}
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tr('Batal')}
          </Button>
          <Button disabled={!eta || busy} onClick={() => eta && onSave(eta.toISOString())}>
            {tr('Simpan estimasi')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** HM lapor (dan HM selesai kalau sudah selesai) diisi/dikoreksi manual; nilai otomatis jadi isian awal. */
function HmDialog({
  b,
  busy,
  onClose,
  onSave,
}: {
  b: Breakdown | null
  busy: boolean
  onClose: () => void
  onSave: (body: { hmAtReport: number | null; hmAtResolve?: number | null }) => void
}) {
  const [report, setReport] = useState('')
  const [resolve, setResolve] = useState('')
  useEffect(() => {
    if (!b) return
    setReport(b.hmAtReport != null ? fmtHmInput(b.hmAtReport) : '')
    setResolve(b.hmAtResolve != null ? fmtHmInput(b.hmAtResolve) : '')
  }, [b])
  const done = b?.status === 'resolved'
  const r = report.trim() === '' ? null : parseHm(report)
  const e = resolve.trim() === '' ? null : parseHm(resolve)
  const badFormat = (report.trim() !== '' && r === null) || (done && resolve.trim() !== '' && e === null)
  const lower = done && r != null && e != null && e < r
  const err = badFormat
    ? tr('Format HM salah. Contoh: 15780,2')
    : lower
      ? tr('HM selesai tidak boleh lebih kecil dari HM lapor.')
      : null
  return (
    <Dialog open={b !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-line bg-surface-2">
        <DialogHeader>
          <DialogTitle>{tr('HM breakdown {0}', b?.unitId ?? '')}</DialogTitle>
          <DialogDescription>
            {tr('Isi atau koreksi kalau HM otomatis kosong atau salah. Disimpan sebagai HM manual.')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-dense text-ink-2">
            <LabelText>{tr('HM lapor')}</LabelText>
            <input
              inputMode="decimal"
              value={report}
              onChange={(ev) => setReport(ev.target.value)}
              placeholder="15780,2"
              aria-invalid={badFormat || lower || undefined}
              className="tabular h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
            />
          </label>
          {done ? (
            <label className="grid gap-1 text-dense text-ink-2">
              <LabelText>{tr('HM selesai')}</LabelText>
              <input
                inputMode="decimal"
                value={resolve}
                onChange={(ev) => setResolve(ev.target.value)}
                placeholder="15784,0"
                aria-invalid={badFormat || lower || undefined}
                className="tabular h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
              />
            </label>
          ) : (
            <p className="text-dense text-ink-3">
              {tr('HM selesai bisa diisi setelah breakdown diselesaikan.')}
            </p>
          )}
          {err ? (
            <p role="alert" className="text-dense text-st-breakdown">
              {err}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tr('Batal')}
          </Button>
          <Button
            disabled={busy || err !== null}
            onClick={() => onSave(done ? { hmAtReport: r, hmAtResolve: e } : { hmAtReport: r })}
          >
            {tr('Simpan HM')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReportDialog({
  open,
  onOpenChange,
  categories,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  categories: { code: string; name: string }[]
}) {
  const qc = useQueryClient()
  const units = useUnitsField('st')
  const [unitId, setUnitId] = useState('')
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
          <label className="grid gap-1 text-dense text-ink-2">
            <LabelText required>Unit</LabelText>
            <select
              aria-required
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
            >
              <option value="">{tr('Pilih unit')}</option>
              {ids.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-dense text-ink-2">
            <LabelText required>{tr('Kategori')}</LabelText>
            <select
              aria-required
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              className="h-9 rounded-control border border-line bg-surface-1 px-2 text-ui text-ink"
            >
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-dense text-ink-2">
            {tr('Catatan')}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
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

'use client'

import { fmtDuration, fmtNumber, fmtTime, fmtTimeSec, tzLabel } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapPin, Plus, Truck, Wrench } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ReplacementSheet } from '@/components/dispatch/replacement-sheet'
import { Badge } from '@/components/live/status-badge'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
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
  engineSeconds: number | null
}

type Board = { items: Breakdown[]; categories: { code: string; name: string }[]; now: string }

/** kategori Lainnya: dipakai laporan tablet yang belum dikategorikan */
const UNCATEGORIZED = 'B09'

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
                  : tr('Laporan diterima'),
      )
      if (a === 'set_eta') setEtaFor(null)
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal memperbarui. Coba lagi.')),
  })

  const now = siteNow().getTime()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const shown = (board.data?.items ?? []).filter(
    (b) =>
      (cat === 'all' || b.categoryCode === cat) &&
      matchesQuery(q, b.unitId, b.unitModel, b.categoryName, b.locationLabel, b.operatorName, b.assignedTo),
  )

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
          <div className="grid grid-cols-5 gap-3">
            {COLUMNS.map((col) => {
              const items = shown.filter((b) => b.status === col.status)
              const filtered = q.trim() !== '' || cat !== 'all'
              return (
                <section
                  key={col.status}
                  aria-label={col.title}
                  className="flex min-h-[420px] flex-col rounded-control border border-line bg-surface-1"
                >
                  <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                    <h2 className="min-w-0">
                      <Badge
                        tone={BREAKDOWN_TONE[col.status] ?? 'neutral'}
                        className="text-dense font-semibold"
                      >
                        {col.title}
                      </Badge>
                    </h2>
                    <span className="tabular text-dense text-ink-2">{items.length}</span>
                  </header>
                  <div className="flex flex-1 flex-col gap-2 p-2">
                    {items.length === 0 ? (
                      <p className="px-1 py-2 text-label text-ink-3">
                        {filtered
                          ? tr('Tidak ada yang cocok dengan filter.')
                          : col.status === 'reported'
                            ? tr(
                                'Belum ada breakdown baru. Laporan dari tablet operator akan muncul di sini.',
                              )
                            : col.hint}
                      </p>
                    ) : (
                      items.map((b) => (
                        <Card
                          key={b.id}
                          b={b}
                          now={now}
                          busy={update.isPending}
                          onAction={(body) => update.mutate({ id: b.id, body })}
                          onReplace={() => setReplaceFor(b.unitId)}
                          onEta={() => setEtaFor(b)}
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
                      ))
                    )}
                  </div>
                </section>
              )
            })}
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
      <BreakdownStats />
    </PageBody>
  )
}

function Card({
  b,
  now,
  busy,
  onAction,
  onReplace,
  onEta,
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
  onReplace: () => void
  onEta: () => void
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
  const [assignee, setAssignee] = useState('LV-02')
  // laporan tablet masuk tanpa kategori (B09 Lainnya): mekanik/dispatcher memilih kategori aslinya
  const uncategorized = b.categoryCode === UNCATEGORIZED
  return (
    <article
      className={cn(
        'flex flex-col gap-2 rounded-control border bg-surface-2 p-3',
        b.status === 'reported' ? 'border-st-breakdown/60' : 'border-line',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col">
          <Link
            href="/live"
            onClick={() => useLive.getState().select(b.unitId)}
            className="stretch-condensed text-section font-semibold text-ink hover:underline"
          >
            {b.unitId}
          </Link>
          <span className="text-label text-ink-2">{b.unitModel}</span>
        </div>
        <span className="tabular rounded-sign border border-line px-1.5 py-0.5 text-label text-ink">
          {fmtDuration(dur)}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <Wrench className="size-4 shrink-0 text-st-breakdown" aria-hidden />
          <select
            aria-label={tr('Kategori')}
            value={b.categoryCode}
            disabled={busy}
            onChange={(e) => onAction({ action: 'set_category', categoryCode: e.target.value })}
            className={cn(
              'h-8 min-w-0 flex-1 rounded-control border bg-surface-1 px-1.5 text-dense text-ink',
              uncategorized ? 'border-accent' : 'border-line',
            )}
          >
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </span>
        {uncategorized ? (
          <span className="pl-5.5 text-label text-accent-text">
            {tr('Belum dikategorikan, pilih kategori setelah cek mekanik')}
          </span>
        ) : null}
      </div>
      {b.hmAtReport != null || b.engineSeconds != null ? (
        <p className="tabular flex flex-wrap gap-x-2 text-label text-ink-2">
          {b.hmAtReport != null ? <span>{tr('HM lapor {0}', fmtNumber(b.hmAtReport, 1))}</span> : null}
          {b.engineSeconds != null && (b.status === 'in_repair' || b.status === 'resolved') ? (
            <span>{tr('Mesin hidup saat breakdown {0}', fmtDuration(b.engineSeconds))}</span>
          ) : null}
        </p>
      ) : null}
      <p className="flex items-start gap-1.5 text-dense text-ink-2">
        <MapPin className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />{' '}
        <span className="flex flex-col">
          {b.locationLabel ?? tr('Lokasi belum diketahui')}
          {b.lat !== null && b.lon !== null ? (
            <span className="tabular text-label text-ink-3">
              {b.lat.toFixed(5)}, {b.lon.toFixed(5)}
            </span>
          ) : null}
        </span>
      </p>
      <p className="text-label text-ink-3">
        {SOURCE[b.source] ?? b.source} {fmtTimeSec(b.reportedAt)}
        {b.operatorName ? `, ${b.operatorName}` : ''}
      </p>
      {b.description ? <p className="whitespace-pre-line text-dense text-ink-2">"{b.description}"</p> : null}
      {b.assignedTo ? (
        <p className="flex items-center gap-1.5 text-label text-ink-2">
          <Truck className="size-3.5" aria-hidden /> {b.assignedTo}
          {mechanic && b.status === 'mechanic_dispatched'
            ? tr(', {0} km/jam, {1}', mechanic.spd, mechanic.loc ?? '')
            : ''}
        </p>
      ) : null}
      {b.status !== 'resolved' ? (
        <p className="flex flex-wrap items-baseline gap-x-2 text-label">
          {b.readyEtaAt ? (
            <span className="text-ink">
              {b.readyEtaByName
                ? tr('Estimasi ready {0} (diubah {1})', etaText(b.readyEtaAt, now), b.readyEtaByName)
                : tr('Estimasi ready {0}', etaText(b.readyEtaAt, now))}
            </span>
          ) : b.mttrMin ? (
            <span className="text-ink-3">
              {tr('Perkiraan perbaikan {0} sampai {1} mnt', b.mttrMin[0], b.mttrMin[1])}
            </span>
          ) : null}
          {b.status !== 'reported' ? (
            <button
              type="button"
              onClick={onEta}
              className="text-ink-2 underline underline-offset-2 hover:text-ink"
            >
              {b.readyEtaAt ? tr('Ubah estimasi') : tr('Isi estimasi ready')}
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-1.5">
        {b.status === 'reported' ? (
          <Button size="sm" disabled={busy} onClick={() => onAction({ action: 'acknowledge' })}>
            {tr('Terima laporan')}
          </Button>
        ) : null}
        {b.status === 'acknowledged' ? (
          <>
            <select
              aria-label={tr('Mekanik')}
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              className="h-8 rounded-control border border-line bg-surface-1 px-1.5 text-dense text-ink"
            >
              <option value="LV-02">{tr('LV-02 Mekanik')}</option>
              <option value="Tim Workshop">{tr('Tim Workshop')}</option>
            </select>
            <Button size="sm" disabled={busy} onClick={() => onAction({ action: 'dispatch', assignee })}>
              {tr('Tugaskan')}
            </Button>
          </>
        ) : null}
        {b.status === 'mechanic_dispatched' ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => onAction({ action: 'start_repair' })}
          >
            {tr('Mulai perbaikan')}
          </Button>
        ) : null}
        {b.status !== 'resolved' && b.status !== 'reported' ? (
          <Button
            size="sm"
            variant={b.status === 'in_repair' ? 'default' : 'ghost'}
            disabled={busy}
            onClick={() => onAction({ action: 'resolve' })}
          >
            {tr('Selesaikan')}
          </Button>
        ) : null}
        {canReplace ? (
          <Button size="sm" variant="outline" onClick={onReplace}>
            {tr('Cari pengganti')}
          </Button>
        ) : null}
        {returnFleet ? (
          <Button
            size="sm"
            variant="secondary"
            className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left"
            disabled={returning}
            onClick={() => onReturn(returnFleet.id)}
          >
            {tr('Kembalikan {0} ke {1}', b.unitId, returnFleet.name)}
          </Button>
        ) : null}
      </div>
      {b.replacementUnitId ? (
        <p className="text-label text-ink-2">{tr('Diganti {0}', b.replacementUnitId)}</p>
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

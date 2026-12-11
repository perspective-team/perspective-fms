'use client'

import {
  type BreakdownStage,
  fmtDateTimeSec,
  fmtDuration,
  fmtNumber,
  fmtTimeSec,
  MECHANIC_ASSIGNEES,
  mechanicAssignMode,
} from '@fms/domain'
import type { AlertLite, AlertType } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, MapPin, MessageSquare, MessageSquarePlus, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ReplacementSheet } from '@/components/dispatch/replacement-sheet'
import { Badge } from '@/components/live/status-badge'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { createDebouncer } from '@/lib/live/event-refetch'
import { useLive } from '@/lib/live/store'
import { ALERT_STATUS, ALERT_TONE } from '@/lib/status'
import { cn } from '@/lib/utils'
import { SEV } from './severity'

export const ALERT_TYPE_LABEL: Record<AlertType, string> = localized(
  localized(
    localized({
      breakdown: 'Breakdown',
      overspeed: 'Overspeed',
      fuel_anomaly: 'Anomali Fuel',
      geofence_violation: 'Area terlarang',
      idle: 'Idle',
      offline: 'Sinyal hilang',
      dispatch_suggestion: 'Saran dispatch',
      hm_missing: 'HM akhir belum diisi',
      fatigue: 'Fatigue operator',
      fit_to_work: 'Operator belum fit',
      left_dump_loaded: 'Keluar area buang bermuatan',
      system: 'Sistem',
    }),
  ),
)

type Detail = AlertLite & {
  refTable: string | null
  refId: number | null
  payload: Record<string, unknown>
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  resolvedAt: string | null
  resolvedBy: string | null
  activity: { id: number; ts: string; actor: string | null; action: string; note: string | null }[]
  /** alert breakdown: tahap & mekanik breakdown saat ini */
  breakdown: { status: BreakdownStage; assignedTo: string | null } | null
}

const FILTERS = localized(
  localized(
    localized([
      { key: 'open', label: 'Terbuka', status: 'open,acknowledged,in_progress' },
      { key: 'done', label: 'Selesai', status: 'resolved,dismissed' },
      { key: 'all', label: 'Semua', status: '' },
    ] as const),
  ),
)

const ACTION_TEXT: Record<string, string> = localized(
  localized(
    localized({
      created: 'Dibuat',
      acknowledged: 'Diterima',
      assigned: 'Ditugaskan',
      note: 'Catatan',
      resolved: 'Diselesaikan',
      dismissed: 'Diabaikan',
    }),
  ),
)

/** Penugasan alert selain breakdown. Alert breakdown memakai MECHANIC_ASSIGNEES (sama dengan papan Breakdown). */
const OTHER_ASSIGNEES = localized(localized(localized(['Tim Safety', 'Pengawas LV-01', 'Fuelman'])))

const SORTS = localized(
  localized(
    localized([
      { key: 'newest', label: 'Terbaru dulu' },
      { key: 'oldest', label: 'Terlama dulu' },
      { key: 'severity', label: 'Tingkat tertinggi' },
    ] as const),
  ),
)
type Sort = (typeof SORTS)[number]['key']

const SEV_RANK: Record<AlertLite['severity'], number> = { critical: 0, warning: 1, info: 2 }

const time = (a: AlertLite) => new Date(a.createdAt).getTime()
const SORT_FN: Record<Sort, (a: AlertLite, b: AlertLite) => number> = {
  newest: (a, b) => time(b) - time(a),
  oldest: (a, b) => time(a) - time(b),
  severity: (a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || time(b) - time(a),
}

export function AlertsView() {
  const router = useRouter()
  const params = useSearchParams()
  const qc = useQueryClient()
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('open')
  const [type, setType] = useState<AlertType | 'all'>('all')
  const [hours, setHours] = useState(24)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const openId = params.get('id') ? Number(params.get('id')) : null
  const liveAlerts = useLive((s) => s.alerts)

  const qs = useMemo(() => {
    const p = new URLSearchParams({ hours: String(hours) })
    const st = FILTERS.find((f) => f.key === filter)?.status
    if (st) p.set('status', st)
    if (type !== 'all') p.set('type', type)
    return p.toString()
  }, [filter, type, hours])

  const list = useQuery({
    queryKey: ['alerts', qs],
    queryFn: () => api<{ items: AlertLite[]; open: number }>(`/api/alerts?${qs}`),
  })

  // alert baru / berubah dari SSE: muat ulang daftar, ledakan event jadi paling banyak 1 request per detik
  const reload = useMemo(
    () => createDebouncer(() => void qc.invalidateQueries({ queryKey: ['alerts'] }), 1000),
    [qc],
  )
  useEffect(() => () => reload.cancel(), [reload])
  // biome-ignore lint/correctness/useExhaustiveDependencies: dipicu perubahan alert live
  useEffect(() => reload.trigger(), [liveAlerts, reload])

  const items = (list.data?.items ?? [])
    .filter((a) => matchesQuery(q, a.unitId, a.title, a.locationLabel, ALERT_TYPE_LABEL[a.type]))
    .sort(SORT_FN[sort])

  const select = (id: number | null) => router.replace(id ? `/alerts?id=${id}` : '/alerts', { scroll: false })

  return (
    <PageBody>
      <PageHeader
        title="Alert Center"
        description={tr(
          'Kejadian yang perlu ditindaklanjuti. Klik baris untuk detail, terima, tugaskan, atau selesaikan.',
        )}
        actions={
          list.data ? (
            <span className="tabular rounded-control border border-line px-3 py-1.5 text-dense text-ink-2">
              {tr('{0} terbuka', fmtNumber(list.data.open))}
            </span>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <fieldset className="flex gap-1">
          <legend className="sr-only">Status</legend>
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                filter === f.key
                  ? 'border-accent-line/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {f.label}
            </button>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-dense text-ink-2">
          {tr('Tipe')}
          <select
            value={type}
            onChange={(e) => setType(e.target.value as AlertType | 'all')}
            className="h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
          >
            <option value="all">{tr('Semua tipe')}</option>
            {(Object.keys(ALERT_TYPE_LABEL) as AlertType[]).map((t) => (
              <option key={t} value={t}>
                {ALERT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-dense text-ink-2">
          {tr('Periode')}
          <select
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
          >
            <option value={12}>{tr('12 jam')}</option>
            <option value={24}>{tr('24 jam')}</option>
            <option value={168}>{tr('7 hari')}</option>
            <option value={720}>{tr('30 hari')}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-dense text-ink-2">
          {tr('Urutkan')}
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder={tr('Cari unit, kejadian, atau lokasi')}
          className="ml-auto"
        />
        {list.data && list.data.items.length > 0 ? (
          <p aria-live="polite" className="tabular w-full text-label text-ink-3">
            {q.trim()
              ? tr('{0} dari {1} alert', fmtNumber(items.length), fmtNumber(list.data.items.length))
              : tr('{0} alert', fmtNumber(items.length))}
          </p>
        ) : null}
      </div>

      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : list.isError ? (
        <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={filter === 'open' ? tr('Tidak ada alert terbuka') : tr('Belum ada alert di periode ini')}
          description={tr(
            'Breakdown dari tablet, overspeed, anomali BBM, dan pelanggaran zona akan muncul di sini begitu terjadi.',
          )}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={tr('Tidak ada yang cocok dengan "{0}"', q.trim())}
          description={tr('Coba kata lain atau hapus pencarian.')}
        />
      ) : (
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full text-dense">
            <thead className="sticky top-0 bg-surface-1 text-left text-label text-ink-2">
              <tr className="border-b border-line">
                <th className="px-3 py-2 font-medium">{tr('Waktu')}</th>
                <th className="px-3 py-2 font-medium">{tr('Tingkat')}</th>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-3 py-2 font-medium">{tr('Tipe')}</th>
                <th className="px-3 py-2 font-medium">{tr('Kejadian')}</th>
                <th className="px-3 py-2 font-medium">{tr('Lokasi')}</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {items.map((a) => (
                <tr
                  key={a.id}
                  tabIndex={0}
                  onClick={() => select(a.id)}
                  onKeyDown={(e) => e.key === 'Enter' && select(a.id)}
                  className={cn(
                    'cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2',
                    openId === a.id && 'bg-surface-3',
                  )}
                >
                  <td className="tabular px-3 py-2 whitespace-nowrap text-ink-2">
                    {fmtDateTimeSec(a.createdAt)}
                  </td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-ink">
                      <span aria-hidden className={cn('size-2 rounded-full', SEV[a.severity].dot)} />
                      {SEV[a.severity].label}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {a.unitId ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="font-semibold text-ink">{a.unitId}</span>
                        <ChatLink unitId={a.unitId} />
                      </span>
                    ) : (
                      <span className="text-ink-3">-</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-ink-2">{ALERT_TYPE_LABEL[a.type]}</td>
                  <td className="px-3 py-2 text-ink">{a.title}</td>
                  <td className="max-w-[260px] truncate px-3 py-2 text-ink-2">{a.locationLabel ?? '-'}</td>
                  <td className="px-3 py-2">
                    <Badge tone={ALERT_TONE[a.status]} fixed>
                      {ALERT_STATUS[a.status]}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AlertDrawer id={openId} onClose={() => select(null)} />
    </PageBody>
  )
}

/** Pintasan chat ke tablet unit (halaman Chat, percakapan unit). Klik tidak membuka detail baris. */
function ChatLink({ unitId }: { unitId: string }) {
  return (
    <Button asChild size="icon-sm" variant="ghost" className="size-7">
      <Link
        href={`/chat?c=unit:${unitId}`}
        aria-label={tr('Chat ke tablet {0}', unitId)}
        title={tr('Chat ke tablet {0}', unitId)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <MessageSquare />
      </Link>
    </Button>
  )
}

function AlertDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [assignee, setAssignee] = useState('')
  const [replaceFor, setReplaceFor] = useState<string | null>(null)
  // isian milik alert yang sedang dibuka: pindah alert = mulai kosong (#51)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset dipicu pergantian id
  useEffect(() => {
    setNote('')
    setAssignee('')
  }, [id])
  const detail = useQuery({
    queryKey: ['alert', id],
    queryFn: () => api<Detail>(`/api/alerts/${id}`),
    enabled: id !== null,
  })
  const act = useMutation({
    // id ikut di variabel: aksi yang masih jalan saat drawer pindah tetap menulis ke alert asalnya (#51)
    mutationFn: (v: { id: number; action: string; body?: Record<string, unknown> }) =>
      api<Detail>(`/api/alerts/${v.id}/${v.action}`, { method: 'POST', json: v.body ?? {} }),
    onSuccess: (d, v) => {
      qc.setQueryData(['alert', v.id], d)
      void qc.invalidateQueries({ queryKey: ['alerts'] })
      if (d.breakdown) void qc.invalidateQueries({ queryKey: ['breakdowns'] })
      if (v.action === 'note') setNote('')
      toast.success(
        v.action === 'resolve'
          ? tr('Alert diselesaikan')
          : v.action === 'ack'
            ? tr('Alert diterima')
            : v.action === 'assign'
              ? tr('Ditugaskan ke {0}', String(v.body?.assignee ?? ''))
              : tr('Tersimpan'),
      )
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Aksi gagal, coba lagi')),
  })
  const d = detail.data
  const done = d && (d.status === 'resolved' || d.status === 'dismissed')
  const responseS = d?.acknowledgedAt
    ? (new Date(d.acknowledgedAt).getTime() - new Date(d.createdAt).getTime()) / 1000
    : null
  const resolveS = d?.resolvedAt
    ? (new Date(d.resolvedAt).getTime() - new Date(d.createdAt).getTime()) / 1000
    : null
  // alert breakdown: aturan tahap & daftar mekanik yang sama dengan papan Breakdown
  const bd = d?.breakdown ?? null
  const assignMode = bd ? mechanicAssignMode(bd.status) : null
  const options = bd
    ? MECHANIC_ASSIGNEES.filter((a) => a.id !== bd.assignedTo).map((a) => ({
        value: a.id,
        label: tr(a.label),
      }))
    : OTHER_ASSIGNEES.map((a) => ({ value: a, label: a }))
  const pick = options.some((o) => o.value === assignee) ? assignee : (options[0]?.value ?? '')
  const canAssign = !bd || assignMode !== null

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-line p-0 sm:max-w-[480px]">
        {!d ? (
          <div className="p-6">
            <SheetHeader className="sr-only">
              <SheetTitle>{tr('Detail alert')}</SheetTitle>
              <SheetDescription>{tr('Memuat')}</SheetDescription>
            </SheetHeader>
            {detail.isError ? <ErrorState message={detail.error.message} /> : <LoadingRows rows={6} />}
          </div>
        ) : (
          <>
            <SheetHeader className="gap-2 border-b border-line p-5">
              <div className="flex flex-wrap items-center gap-2 text-label text-ink-2">
                <span aria-hidden className={cn('size-2 rounded-full', SEV[d.severity].dot)} />
                {SEV[d.severity].label}
                <span className="text-ink-3">/</span>
                {ALERT_TYPE_LABEL[d.type]}
                <Badge tone={ALERT_TONE[d.status]} className="ml-auto">
                  {ALERT_STATUS[d.status]}
                </Badge>
              </div>
              <SheetTitle className="text-section font-semibold text-ink">{d.title}</SheetTitle>
              <SheetDescription className="text-ui text-ink-2">{d.message}</SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-5 p-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-dense">
                <div>
                  <dt className="text-label text-ink-2">Unit</dt>
                  <dd className="flex items-center gap-1 font-semibold text-ink">
                    {d.unitId ?? '-'}
                    {d.unitId ? <ChatLink unitId={d.unitId} /> : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-label text-ink-2">{tr('Waktu')}</dt>
                  <dd className="tabular text-ink">{fmtDateTimeSec(d.createdAt)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-label text-ink-2">{tr('Lokasi')}</dt>
                  <dd className="flex items-center gap-1.5 text-ink">
                    <MapPin className="size-4 text-ink-3" aria-hidden />
                    {d.locationLabel ?? '-'}
                    {d.unitId ? (
                      <Link
                        className="ml-auto text-accent-text hover:underline"
                        href={`/live?unit=${d.unitId}`}
                        onClick={() => useLive.getState().select(d.unitId)}
                      >
                        {tr('Lihat di peta')}
                      </Link>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-label text-ink-2">{tr('Waktu respon')}</dt>
                  <dd className="tabular text-ink">
                    {responseS != null ? fmtDuration(responseS) : tr('Belum diterima')}
                  </dd>
                </div>
                <div>
                  <dt className="text-label text-ink-2">{tr('Sampai selesai')}</dt>
                  <dd className="tabular text-ink">{resolveS != null ? fmtDuration(resolveS) : '-'}</dd>
                </div>
                <PayloadRows type={d.type} payload={d.payload} />
              </dl>

              {!done ? (
                <div className="flex flex-col gap-3 rounded-control border border-line p-3">
                  <div className="flex flex-wrap gap-2">
                    {d.status === 'open' ? (
                      <Button
                        size="sm"
                        onClick={() => act.mutate({ id: d.id, action: 'ack' })}
                        disabled={act.isPending}
                      >
                        <CheckCheck /> {tr('Terima')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => act.mutate({ id: d.id, action: 'resolve' })}
                      disabled={act.isPending}
                    >
                      {tr('Selesaikan')}
                    </Button>
                    {d.type === 'breakdown' && d.unitId ? (
                      <Button size="sm" variant="outline" onClick={() => setReplaceFor(d.unitId)}>
                        {tr('Cari pengganti')}
                      </Button>
                    ) : null}
                  </div>
                  {bd?.assignedTo ? (
                    <p className="text-dense text-ink-2">
                      {tr('Mekanik saat ini')}:{' '}
                      <span className="font-semibold text-ink">{bd.assignedTo}</span>
                    </p>
                  ) : null}
                  {canAssign ? (
                    <div className="flex gap-2">
                      <select
                        aria-label={bd ? tr('Mekanik') : tr('Tugaskan ke')}
                        value={pick}
                        onChange={(e) => setAssignee(e.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
                      >
                        {options.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => act.mutate({ id: d.id, action: 'assign', body: { assignee: pick } })}
                        disabled={act.isPending || !pick}
                      >
                        <UserPlus />{' '}
                        {assignMode === 'reassign'
                          ? tr('Ganti mekanik')
                          : bd
                            ? tr('Tugaskan mekanik')
                            : tr('Tugaskan')}
                      </Button>
                    </div>
                  ) : bd?.status === 'reported' ? (
                    <p className="text-label text-ink-3">
                      {tr('Terima laporan dulu, lalu tugaskan mekanik.')}
                    </p>
                  ) : bd?.status === 'in_repair' ? (
                    <p className="text-label text-ink-3">
                      {tr('Mekanik sedang memperbaiki. Mekanik tidak diganti selama perbaikan berjalan.')}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (note.trim()) act.mutate({ id: d.id, action: 'note', body: { note } })
                }}
              >
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={tr('Tambah catatan penanganan')}
                  aria-label={tr('Catatan')}
                  className="h-8 flex-1 rounded-control border border-line bg-surface-2 px-2.5 text-dense text-ink placeholder:text-ink-3"
                />
                <Button type="submit" size="sm" variant="secondary" disabled={!note.trim() || act.isPending}>
                  <MessageSquarePlus /> {tr('Catat')}
                </Button>
              </form>

              <section aria-label="Timeline">
                <h3 className="mb-2 text-ui font-semibold text-ink">Timeline</h3>
                <ol className="flex flex-col gap-2 border-l border-line pl-4">
                  {d.activity.map((x) => (
                    <li key={x.id} className="relative">
                      <span
                        aria-hidden
                        className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-ink-3"
                      />
                      <p className="text-dense text-ink">
                        {ACTION_TEXT[x.action] ?? x.action}
                        <span className="text-ink-3"> {tr('oleh {0}', x.actor ?? 'sistem')}</span>
                      </p>
                      {x.note ? <p className="text-dense text-ink-2">{x.note}</p> : null}
                      <time className="tabular text-label text-ink-3">{fmtTimeSec(x.ts)}</time>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </>
        )}
      </SheetContent>
      <ReplacementSheet unitId={replaceFor} onClose={() => setReplaceFor(null)} />
    </Sheet>
  )
}

function PayloadRows({ type, payload }: { type: AlertType; payload: Record<string, unknown> }) {
  const n = (k: string) => (typeof payload[k] === 'number' ? (payload[k] as number) : null)
  if (type === 'overspeed') {
    return (
      <>
        <div>
          <dt className="text-label text-ink-2">{tr('Speed tertinggi')}</dt>
          <dd className="tabular font-semibold text-sev-serious">
            {tr('{0} km/jam', fmtNumber(n('maxSpeedKmh')))}
          </dd>
        </div>
        <div>
          <dt className="text-label text-ink-2">{tr('Batas')}</dt>
          <dd className="tabular text-ink">{tr('{0} km/jam', fmtNumber(n('limitKmh')))}</dd>
        </div>
      </>
    )
  }
  if (type === 'fuel_anomaly' && n('liters') != null) {
    return (
      <>
        <div>
          <dt className="text-label text-ink-2">{tr('Isi ulang')}</dt>
          <dd className="tabular text-ink">{fmtNumber(n('liters'))} L</dd>
        </div>
        <div>
          <dt className="text-label text-ink-2">{tr('Terpakai (flow meter)')}</dt>
          <dd className="tabular text-ink">{fmtNumber(n('consumed'))} L</dd>
        </div>
        <div>
          <dt className="text-label text-ink-2">{tr('Selisih')}</dt>
          <dd className="tabular font-semibold text-st-breakdown">{fmtNumber(n('deviationPct'), 1)}%</dd>
        </div>
      </>
    )
  }
  return null
}

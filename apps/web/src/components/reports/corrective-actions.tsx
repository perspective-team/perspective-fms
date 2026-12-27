'use client'

import { fmtDate, fmtNumber, fmtPct, plusDays, siteDate, startOfSiteDate } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Minus,
  Pencil,
  Plus,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/live/status-badge'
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
import { Input } from '@/components/ui/input'
import { RequiredMark } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { cn } from '@/lib/utils'
import type { CorrectiveActionDto } from '@/server/modules/corrective-actions/corrective-actions.service'

type Status = CorrectiveActionDto['status']
export type ParetoRow = { label: string; key: string | null; hours: number }

const KEY = ['corrective-actions']
const STATUS = localized({
  open: { label: 'Terbuka', tone: 'neutral' as const, icon: CircleDashed },
  in_progress: { label: 'Dikerjakan', tone: 'info' as const, icon: Clock },
  done: { label: 'Selesai', tone: 'operating' as const, icon: CircleCheck },
})

const dateOf = (d: string) => fmtDate(startOfSiteDate(d))
const today = () => siteDate(new Date())
const overdue = (a: CorrectiveActionDto) => a.status !== 'done' && a.dueDate < today()

export function useCorrectiveActions(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => api<CorrectiveActionDto[]>('/api/corrective-actions'),
    enabled,
    refetchInterval: 60_000,
  })
}

function StatusChip({ status }: { status: Status }) {
  const s = STATUS[status]
  return (
    <Badge tone={s.tone} icon={s.icon}>
      {s.label}
    </Badge>
  )
}

/** Sebelum vs sesudah (jam kendala per 24 jam). Turun = membaik (hijau), naik = memburuk (merah). */
function ImprovementCell({ a }: { a: CorrectiveActionDto }) {
  const i = a.improvement
  const before = tr('Sebelum {0} jam/hari', fmtNumber(i.beforePerDay, 1))
  if (i.afterPerDay == null)
    return (
      <div className="flex flex-col gap-0.5">
        <span className="tabular text-ink-2">{before}</span>
        <span className="text-label text-ink-3">{tr('Sesudah: belum cukup data (minimal 1 jam)')}</span>
      </div>
    )
  const Icon = i.better == null ? Minus : i.better ? TrendingDown : TrendingUp
  return (
    <div className="flex flex-col gap-0.5">
      <span className="tabular text-ink-2">{before}</span>
      <span
        className={cn(
          'tabular flex items-center gap-1 font-semibold',
          i.better == null ? 'text-ink-2' : i.better ? 'text-st-operating' : 'text-sev-serious',
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        {tr('Sesudah {0} jam/hari', fmtNumber(i.afterPerDay, 1))}
        {i.deltaPct != null ? ` (${i.deltaPct > 0 ? '+' : ''}${fmtPct(i.deltaPct)})` : null}
        <span className="sr-only">
          {i.better == null ? tr('tidak berubah') : i.better ? tr('membaik') : tr('memburuk')}
        </span>
      </span>
    </div>
  )
}

/** Baris pareto berkunci + jumlah tindakan belum selesai + tombol tambah. */
export function ParetoActions({
  rows,
  actions,
  onAdd,
  onShow,
}: {
  rows: ParetoRow[]
  actions: CorrectiveActionDto[] | undefined
  onAdd: (row: ParetoRow) => void
  onShow: (key: string) => void
}) {
  const readOnly = useReadOnly()
  const keyed = rows.filter((r): r is ParetoRow & { key: string } => r.key !== null)
  if (keyed.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-label font-medium text-ink-2">{tr('Tindakan per kendala')}</h3>
      <ul className="divide-y divide-line-subtle rounded-control border border-line">
        {keyed.map((r) => {
          const n = actions?.filter((a) => a.problemKey === r.key && a.status !== 'done').length ?? 0
          return (
            <li key={r.key} className="flex items-center gap-2 px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-dense text-ink" title={r.label}>
                {r.label}
              </span>
              <span className="tabular shrink-0 text-label text-ink-3">
                {tr('{0} jam', fmtNumber(r.hours, 1))}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="tabular shrink-0"
                disabled={n === 0}
                onClick={() => onShow(r.key)}
                aria-label={tr('{0} tindakan belum selesai untuk {1}', n, r.label)}
              >
                {tr('{0} tindakan', n)}
              </Button>
              {readOnly ? null : (
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => onAdd(r)}
                  title={tr('Tambah tindakan')}
                  aria-label={tr('Tambah tindakan untuk {0}', r.label)}
                >
                  <Plus aria-hidden />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Daftar tindakan perbaikan + peningkatan. `filterKey` = cuma tindakan satu kendala. */
export function ActionsSection({
  filterKey,
  onClearFilter,
  onEdit,
}: {
  filterKey: string | null
  onClearFilter: () => void
  onEdit: (a: CorrectiveActionDto) => void
}) {
  const q = useCorrectiveActions()
  const readOnly = useReadOnly()
  const qc = useQueryClient()
  const close = useMutation({
    mutationFn: (id: number) =>
      api(`/api/corrective-actions/${id}`, { method: 'PATCH', json: { status: 'done' } }),
    onSuccess: () => {
      toast.success(tr('Tindakan ditandai selesai'))
      void qc.invalidateQueries({ queryKey: KEY })
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : tr('Tindakan gagal disimpan. Coba lagi.')),
  })
  const list = (q.data ?? []).filter((a) => !filterKey || a.problemKey === filterKey)
  const filterLabel = q.data?.find((a) => a.problemKey === filterKey)?.problemLabel

  return (
    <section
      className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4"
      id="tindakan"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section font-semibold text-ink">{tr('Tindakan perbaikan')}</h2>
          <p className="text-dense text-ink-2">
            {tr(
              'Peningkatan = jam kendala per 24 jam sebelum tindakan dibuat dibanding sesudahnya. Turun berarti membaik.',
            )}
          </p>
        </div>
        {filterKey ? (
          <Button variant="outline" size="sm" onClick={onClearFilter}>
            <X aria-hidden />
            {tr('Kendala: {0}', filterLabel ?? filterKey)}
          </Button>
        ) : null}
      </div>
      {q.isPending ? (
        <LoadingRows rows={3} />
      ) : failed(q) ? (
        <ErrorState
          message={q.error?.message ?? tr('Tindakan perbaikan gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          title={tr('Belum ada tindakan perbaikan')}
          description={
            readOnly
              ? undefined
              : tr('Pilih kendala di Pareto kendala lalu tekan tombol tambah untuk mencatat tindakannya.')
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full min-w-[760px] text-dense">
            <thead className="bg-surface-2 text-label text-ink-2">
              <tr className="border-b border-line">
                <th className="px-3 py-2 text-left font-medium">{tr('Tindakan')}</th>
                <th className="px-3 py-2 text-left font-medium">PIC</th>
                <th className="px-3 py-2 text-left font-medium">{tr('Jatuh tempo')}</th>
                <th className="px-3 py-2 text-left font-medium">Status</th>
                <th className="px-3 py-2 text-left font-medium">{tr('Peningkatan')}</th>
                {readOnly ? null : (
                  <th className="px-3 py-2 text-right font-medium">
                    <span className="sr-only">{tr('Aksi')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {list.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className="max-w-[320px] px-3 py-2">
                    <p className="font-semibold text-ink">{a.title}</p>
                    <p className="text-label text-ink-3">{a.problemLabel}</p>
                    {a.description ? <p className="mt-1 line-clamp-2 text-ink-2">{a.description}</p> : null}
                  </td>
                  <td className="px-3 py-2 text-ink">{a.pic}</td>
                  <td className="tabular px-3 py-2">
                    <span className={overdue(a) ? 'font-semibold text-sev-serious' : 'text-ink'}>
                      {dateOf(a.dueDate)}
                    </span>
                    {overdue(a) ? (
                      <div className="mt-1">
                        <Badge tone="serious" icon={TriangleAlert}>
                          {tr('Lewat tempo')}
                        </Badge>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <StatusChip status={a.status} />
                  </td>
                  <td className="px-3 py-2">
                    <ImprovementCell a={a} />
                  </td>
                  {readOnly ? null : (
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1.5">
                        <Button variant="edit" size="sm" onClick={() => onEdit(a)}>
                          <Pencil aria-hidden />
                          {tr('Ubah')}
                        </Button>
                        {a.status !== 'done' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={close.isPending}
                            onClick={() => close.mutate(a.id)}
                          >
                            <CircleCheck aria-hidden />
                            {tr('Selesai')}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const labelCls = 'text-label font-medium text-ink-2'
const fieldCls =
  'rounded-control border border-line bg-surface-2 px-3 text-ui text-ink outline-none focus-visible:border-accent-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-line'

export type ActionDialogState =
  | {
      mode: 'create'
      row: ParetoRow & { key: string }
      /** hasil `periodParams`: rentang tanggal ikut `fromAt`/`toAt` supaya baseline sama dengan layar */
      period: Record<string, string>
      periodLabel: string
    }
  | { mode: 'edit'; action: CorrectiveActionDto }

/** Tambah (dari baris pareto) atau ubah tindakan perbaikan, termasuk status. */
export function ActionDialog({ state, onClose }: { state: ActionDialogState | null; onClose: () => void }) {
  return (
    <Dialog open={state !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-lg">
        {state ? (
          <ActionForm
            key={state.mode === 'edit' ? state.action.id : state.row.key}
            state={state}
            onDone={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ActionForm({ state, onDone }: { state: ActionDialogState; onDone: () => void }) {
  const qc = useQueryClient()
  const uid = useId()
  const a = state.mode === 'edit' ? state.action : null
  const [title, setTitle] = useState(a?.title ?? '')
  const [description, setDescription] = useState(a?.description ?? '')
  const [pic, setPic] = useState(a?.pic ?? '')
  const [dueDate, setDueDate] = useState(a?.dueDate ?? plusDays(today(), 7))
  const [status, setStatus] = useState<Status>(a?.status ?? 'open')
  const [error, setError] = useState<string | null>(null)
  const valid = title.trim().length >= 3 && pic.trim().length >= 2 && dueDate !== ''

  const save = useMutation({
    mutationFn: () =>
      state.mode === 'edit'
        ? api(`/api/corrective-actions/${state.action.id}`, {
            method: 'PATCH',
            json: { title, description, pic, dueDate, status },
          })
        : api('/api/corrective-actions', {
            method: 'POST',
            json: { problemKey: state.row.key, ...state.period, title, description, pic, dueDate },
          }),
    onMutate: () => setError(null),
    onSuccess: () => {
      toast.success(state.mode === 'edit' ? tr('Tindakan disimpan') : tr('Tindakan dicatat'))
      void qc.invalidateQueries({ queryKey: KEY })
      onDone()
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : tr('Tindakan gagal disimpan. Coba lagi.')),
  })

  const id = (k: string) => `${uid}-${k}`
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !save.isPending) save.mutate()
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">
          {state.mode === 'edit' ? tr('Ubah tindakan perbaikan') : tr('Tambah tindakan perbaikan')}
        </DialogTitle>
        <DialogDescription className="text-ui text-ink-2">
          {state.mode === 'edit'
            ? tr(
                'Kendala: {0}. Baseline {1} jam saat dibuat.',
                state.action.problemLabel,
                fmtNumber(state.action.baselineHours, 1),
              )
            : tr(
                'Kendala: {0}. Baseline {1} jam ({2}) disimpan untuk melihat peningkatan nanti.',
                state.row.label,
                fmtNumber(state.row.hours, 1),
                state.periodLabel,
              )}
        </DialogDescription>
      </DialogHeader>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-control border border-st-breakdown/40 bg-st-breakdown/5 p-3 text-ui text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-breakdown" aria-hidden />
          {error}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('title')} className={labelCls}>
          {tr('Judul tindakan')}
          <RequiredMark />
        </label>
        <Input
          id={id('title')}
          aria-required
          value={title}
          maxLength={120}
          autoComplete="off"
          placeholder={tr('Contoh: tambah excavator cadangan di front utara')}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('desc')} className={labelCls}>
          {tr('Deskripsi')}
        </label>
        <textarea
          id={id('desc')}
          placeholder={tr('Contoh: antrean di front utara lebih dari 10 menit')}
          value={description}
          maxLength={1000}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
          className={cn(fieldCls, 'py-2')}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('pic')} className={labelCls}>
            PIC
            <RequiredMark />
          </label>
          <Input
            id={id('pic')}
            aria-required
            value={pic}
            maxLength={80}
            autoComplete="off"
            placeholder={tr('Nama penanggung jawab')}
            onChange={(e) => setPic(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('due')} className={labelCls}>
            {tr('Jatuh tempo')}
            <RequiredMark />
          </label>
          <Input
            id={id('due')}
            type="date"
            aria-required
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="tabular"
          />
        </div>
      </div>
      {state.mode === 'edit' ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('status')} className={labelCls}>
            Status
          </label>
          <SearchSelect<Status>
            id={id('status')}
            value={status}
            onChange={setStatus}
            options={(['open', 'in_progress', 'done'] as const).map((s) => ({
              value: s,
              label: STATUS[s].label,
            }))}
          />
        </div>
      ) : null}

      <DialogFooter>
        <Button variant="ghost" disabled={save.isPending} onClick={onDone}>
          {tr('Batal')}
        </Button>
        <Button type="submit" disabled={!valid || save.isPending}>
          {save.isPending ? tr('Menyimpan') : tr('Simpan')}
        </Button>
      </DialogFooter>
    </form>
  )
}

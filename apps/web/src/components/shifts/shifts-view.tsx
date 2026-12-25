'use client'

import {
  fmtClock,
  fmtDateTime,
  fmtTime,
  fmtWeekdayDate,
  SHIFT_NAMES,
  type ShiftChangeInput,
  type ShiftField,
  type ShiftSchedule,
  scheduleFromWire,
  shiftAtIn,
  shiftsBetween,
  tzLabel,
  versionFromWire,
} from '@fms/domain'
import type { ShiftCode } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRightLeft,
  Ban,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  History,
  LoaderCircle,
  type LucideIcon,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageBody, PageHeader } from '@/components/shell/page-header'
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
import { ApiError, api } from '@/lib/api'
import { tr, trData } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import type { PreviewResult, ShiftsOverview, ShiftVersionRow, ShiftVersionStatus } from '@/lib/shifts'
import { cn } from '@/lib/utils'
import { describePlan, lengthLabel } from './describe'
import { ScheduleStrip } from './schedule-strip'
import { ShiftTimeline } from './shift-timeline'
import { normalizeClock } from './time'
import { TimeField } from './time-field'

const H = 3_600_000
const FIELDS: readonly ShiftField[] = ['dsStart', 'nsStart', 'dsIshomaStart', 'nsIshomaStart']

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function inputOf(v: ShiftChangeInput): ShiftChangeInput {
  return {
    dsStart: v.dsStart,
    nsStart: v.nsStart,
    dsIshomaStart: v.dsIshomaStart,
    nsIshomaStart: v.nsIshomaStart,
  }
}

function sameInput(a: ShiftChangeInput, b: ShiftChangeInput): boolean {
  return FIELDS.every((f) => a[f] === b[f])
}

/** Nilai `v` stabil selama `ms` (pratinjau tidak dihitung tiap ketikan). */
function useDebounced<T>(v: T, ms: number): T {
  const [out, setOut] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setOut(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return out
}

type Derived = {
  /** jadwal tanpa perubahan terjadwal (dasar rencana baru) */
  base: ShiftSchedule
  active: ShiftVersionRow
  pending: ShiftVersionRow | null
  /** versi terakhir di `base` (isi awal form) */
  latest: ShiftChangeInput
}

function derive(d: ShiftsOverview): Derived | null {
  const live = d.versions.filter((v) => v.status !== 'cancelled')
  const active = live.find((v) => v.status === 'active')
  if (!active) return null
  const pending = live.find((v) => v.status === 'scheduled' || v.status === 'transition') ?? null
  const baseRows = live.filter((v) => v.status !== 'scheduled')
  const base = scheduleFromWire(baseRows)
  const last = base[base.length - 1]
  return { base, active, pending, latest: inputOf(last ?? active) }
}

function pendingPlan(base: ShiftSchedule, row: ShiftVersionRow) {
  const start = row.transitionStart ?? ''
  const prior = base.filter((v) => v.effectiveFrom.getTime() < new Date(row.effectiveFrom ?? 0).getTime())
  const code: ShiftCode = shiftAtIn(prior.length > 0 ? prior : base, new Date(start)).code
  return { transition: { code, start, end: row.effectiveFrom ?? '' }, version: inputOf(row) }
}

export function ShiftsView({ nav }: { nav?: React.ReactNode }) {
  const readOnly = useReadOnly()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['shifts'], queryFn: () => api<ShiftsOverview>('/api/shifts') })
  const derived = useMemo(() => (q.data ? derive(q.data) : null), [q.data])

  return (
    <PageBody className="gap-6">
      <PageHeader
        title={tr('Jam shift')}
        description={tr(
          'Atur jam mulai Shift Siang, Shift Malam, dan ISHOMA. Perubahan berlaku mulai shift berikutnya lewat satu shift transisi, shift yang sedang berjalan dan data lama tidak berubah.',
        )}
      />
      {nav}
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : failed(q) ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : q.data && derived ? (
        <>
          <CurrentSection data={q.data} active={derived.active} />
          {derived.pending ? (
            <PendingCard
              row={derived.pending}
              plan={pendingPlan(derived.base, derived.pending)}
              onCancelled={(next) => qc.setQueryData(['shifts'], next)}
            />
          ) : null}
          {readOnly ? null : (
            <EditSection
              key={`${derived.latest.dsStart}-${derived.latest.nsStart}-${derived.latest.dsIshomaStart}-${derived.latest.nsIshomaStart}`}
              data={q.data}
              derived={derived}
              onSaved={(next) => qc.setQueryData(['shifts'], next)}
            />
          )}
          <HistorySection versions={q.data.versions} />
        </>
      ) : (
        <ErrorState
          message={tr('Jadwal shift belum bisa dibaca. Muat ulang halaman.')}
          onRetry={() => q.refetch()}
        />
      )}
    </PageBody>
  )
}

function Section({
  title,
  description,
  children,
  className,
  ...rest
}: {
  title: string
  description?: string
  children: React.ReactNode
  className?: string
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('flex flex-col gap-4 rounded-control border border-line bg-surface-1 p-5', className)}
      {...rest}
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-semibold text-ink">{title}</h2>
        {description ? <p className="text-dense text-ink-2">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------- jadwal sekarang

function CurrentSection({ data, active }: { data: ShiftsOverview; active: ShiftVersionRow }) {
  const w = data.ishomaWindowMin
  const ds = minutes(active.dsStart)
  const ns = minutes(active.nsStart)
  const cards: { code: ShiftCode; start: string; end: string; len: number; ish: string; ishEnd: number }[] = [
    {
      code: 'DS',
      start: active.dsStart,
      end: active.nsStart,
      len: ns - ds,
      ish: active.dsIshomaStart,
      ishEnd: minutes(active.dsIshomaStart) + w,
    },
    {
      code: 'NS',
      start: active.nsStart,
      end: active.dsStart,
      len: 24 * 60 - (ns - ds),
      ish: active.nsIshomaStart,
      ishEnd: minutes(active.nsIshomaStart) + w,
    },
  ]
  const clockOf = (m: number) => {
    const x = ((m % 1440) + 1440) % 1440
    return fmtClock(`${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`)
  }

  return (
    <Section title={tr('Jadwal sekarang')} aria-label={tr('Jadwal sekarang')} data-testid="shifts-current">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {cards.map((c) => (
          <div
            key={c.code}
            className={cn(
              'flex flex-col gap-3 rounded-control border border-line border-l-4 bg-surface-2 p-4',
              c.code === 'DS' ? 'border-l-shift-ds' : 'border-l-shift-ns',
            )}
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-ui font-semibold text-ink">{trData(SHIFT_NAMES[c.code])}</h3>
              <span className="text-dense tabular-nums text-ink-2">{lengthLabel(c.len * 60_000)}</span>
            </div>
            <p className="text-kpi font-semibold tabular-nums text-ink [font-stretch:75%]">
              {fmtClock(c.start)} <span className="text-section font-normal text-ink-3">{tr('sampai')}</span>{' '}
              {fmtClock(c.end)}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense">
              <dt className="text-ink-3">ISHOMA</dt>
              <dd className="tabular-nums text-ink-2">
                {fmtClock(c.ish)} {tr('sampai')} {clockOf(c.ishEnd)}
              </dd>
              <dt className="text-ink-3">{tr('Giliran')}</dt>
              <dd className="tabular-nums text-ink-2">
                {tr('{0} grup x {1} mnt', data.ishoma.groups, data.ishoma.durationMin)}
              </dd>
            </dl>
          </div>
        ))}
      </div>
      <ShiftTimeline version={active} ishomaWindowMin={w} />
    </Section>
  )
}

// ---------------------------------------------------------------- terjadwal / transisi

function PendingCard({
  row,
  plan,
  onCancelled,
}: {
  row: ShiftVersionRow
  plan: ReturnType<typeof pendingPlan>
  onCancelled: (next: ShiftsOverview) => void
}) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const [open, setOpen] = useState(false)
  const text = describePlan(plan)
  const running = row.status === 'transition'
  const cancel = useMutation({
    mutationFn: () => api<ShiftsOverview>('/api/shifts/scheduled', { method: 'DELETE' }),
    onSuccess: (next) => {
      setOpen(false)
      onCancelled(next)
      toast.success(tr('Perubahan jadwal dibatalkan, jadwal lama tetap berlaku'))
    },
    onError: (e) => {
      setOpen(false)
      toast.error(e instanceof ApiError ? e.message : tr('Perubahan belum dibatalkan. Coba lagi.'))
      void qc.invalidateQueries({ queryKey: ['shifts'] })
    },
  })
  const label = running ? tr('Shift transisi berjalan') : tr('Terjadwal')

  return (
    <section
      aria-label={label}
      className="flex flex-col gap-3 rounded-control border border-accent-line/60 bg-surface-1 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          {running ? (
            <ArrowRightLeft className="size-5 text-accent-text" aria-hidden />
          ) : (
            <CalendarClock className="size-5 text-accent-text" aria-hidden />
          )}
          <h2 className="text-section font-semibold text-ink">{label}</h2>
        </div>
        {running || readOnly ? null : (
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            <Ban />
            {tr('Batalkan perubahan')}
          </Button>
        )}
      </div>
      <PlanSentences text={text} />
      <p className="text-label text-ink-3">
        {tr('Disimpan {0} oleh {1}', fmtDateTime(row.createdAt), row.createdByName ?? tr('Bawaan'))}
        {running ? ` ${tr('Shift transisi sudah mulai, jadi tidak bisa dibatalkan lagi.')}` : ''}
      </p>
      <Dialog open={open} onOpenChange={(o) => !cancel.isPending && setOpen(o)}>
        <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="text-section font-semibold text-ink">
              {tr('Batalkan perubahan jadwal?')}
            </DialogTitle>
            <DialogDescription className="text-ui text-ink-2">
              {tr('Jadwal sekarang tetap berlaku. Perubahan ini dicatat sebagai dibatalkan di riwayat.')}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-control border border-line bg-surface-1 p-3">
            <PlanSentences text={text} />
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={cancel.isPending} onClick={() => setOpen(false)}>
              {tr('Batal')}
            </Button>
            <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              {cancel.isPending ? tr('Membatalkan') : tr('Batalkan perubahan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function PlanSentences({ text }: { text: ReturnType<typeof describePlan> }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-ui font-medium text-ink">{text.lead}</p>
      <p className="text-ui text-ink-2">{text.transition}</p>
      <p className="text-ui text-ink-2">{text.after}</p>
    </div>
  )
}

// ---------------------------------------------------------------- ubah jadwal

const FIELD_LABEL: Record<ShiftField, string> = {
  dsStart: 'Mulai Shift Siang',
  nsStart: 'Mulai Shift Malam',
  dsIshomaStart: 'Mulai ISHOMA Shift Siang',
  nsIshomaStart: 'Mulai ISHOMA Shift Malam',
}

function EditSection({
  data,
  derived,
  onSaved,
}: {
  data: ShiftsOverview
  derived: Derived
  onSaved: (next: ShiftsOverview) => void
}) {
  const qc = useQueryClient()
  const [form, setForm] = useState<ShiftChangeInput>(derived.latest)
  const [blurred, setBlurred] = useState<Partial<Record<ShiftField, boolean>>>({})
  const [confirmOpen, setConfirmOpen] = useState(false)

  const normalized = useMemo(() => {
    const out: Partial<ShiftChangeInput> = {}
    for (const f of FIELDS) {
      const n = normalizeClock(form[f])
      if (!n) return null
      out[f] = n
    }
    return out as ShiftChangeInput
  }, [form])
  const unchanged = normalized ? sameInput(normalized, derived.latest) : false
  const input = useDebounced(normalized && !unchanged ? normalized : null, 300)
  const settled = input !== null && normalized !== null && sameInput(input, normalized)

  const preview = useQuery({
    queryKey: ['shifts-preview', input],
    queryFn: () => api<PreviewResult>('/api/shifts/preview', { method: 'POST', json: input }),
    enabled: input !== null,
    staleTime: 0,
  })
  const p = settled && !preview.isFetching ? preview.data : undefined
  const plan = p?.ok ? p : null

  const formatError = (f: ShiftField) =>
    blurred[f] && form[f].trim() !== '' && !normalizeClock(form[f])
      ? tr('Format jam HH:MM, contoh 06:00.')
      : null
  const serverError = p && !p.ok ? p : null
  const errorFor = (f: ShiftField) =>
    formatError(f) ?? (serverError?.field === f ? serverError.message : null)
  const generalError = serverError && serverError.field === null ? serverError.message : null

  const save = useMutation({
    mutationFn: (
      body: ShiftChangeInput & { expectTransitionStart: string; expectScheduledId: number | null },
    ) => api<ShiftsOverview>('/api/shifts', { method: 'POST', json: body }),
    onSuccess: (next, body) => {
      setConfirmOpen(false)
      // form kembali ke jam berlaku; perubahan baru tampil di kartu Terjadwal
      setForm(derived.latest)
      setBlurred({})
      onSaved(next)
      const t = new Date(body.expectTransitionStart)
      toast.success(
        tr('Jadwal shift disimpan, berlaku mulai {0} {1}', fmtWeekdayDate(t), `${fmtTime(t)} ${tzLabel()}`),
      )
    },
    onError: (e) => {
      setConfirmOpen(false)
      toast.error(e instanceof ApiError ? e.message : tr('Jadwal shift belum tersimpan. Coba lagi.'))
      // pratinjau dan jadwal dihitung ulang (shift bisa sudah berganti, SHIFT_PLAN_STALE)
      void qc.invalidateQueries({ queryKey: ['shifts-preview'] })
      void qc.invalidateQueries({ queryKey: ['shifts'] })
    },
  })

  const text = plan && normalized ? describePlan({ transition: plan.transition, version: normalized }) : null
  const canSave = Boolean(plan) && !save.isPending && FIELDS.every((f) => !formatError(f))
  const hasPending = derived.pending?.status === 'scheduled'
  const ishomaHint = tr(
    'Jendela {0} ({1} grup x {2} mnt), harus selesai sebelum shift berakhir.',
    lengthLabel(data.ishomaWindowMin * 60_000),
    data.ishoma.groups,
    data.ishoma.durationMin,
  )

  const strip = useMemo(() => {
    if (!plan) return null
    const now = new Date(plan.now)
    const from = shiftAtIn(derived.base, now).start
    const to = new Date(new Date(plan.version.effectiveFrom ?? plan.transition.end).getTime() + 24 * H)
    const next = [...derived.base, versionFromWire(plan.version)]
    return {
      from,
      to,
      rows: [
        { label: tr('Jadwal sekarang'), shifts: shiftsBetween(derived.base, from, to) },
        { label: tr('Setelah diubah'), shifts: shiftsBetween(next, from, to) },
      ],
    }
  }, [plan, derived.base])

  return (
    <Section
      title={tr('Ubah jadwal')}
      description={tr('Ketik jam (contoh 0700 atau 7.30) atau pilih dari daftar tiap 15 menit.')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FIELDS.map((f) => (
          <TimeField
            key={f}
            id={`shift-${f}`}
            label={tr(FIELD_LABEL[f])}
            required
            value={form[f]}
            onChange={(v) => setForm((cur) => ({ ...cur, [f]: v }))}
            onBlur={() => setBlurred((cur) => ({ ...cur, [f]: true }))}
            error={errorFor(f)}
            hint={f === 'dsIshomaStart' || f === 'nsIshomaStart' ? ishomaHint : null}
          />
        ))}
      </div>
      {hasPending ? (
        <p className="flex items-center gap-2 text-dense text-ink-2">
          <CalendarClock className="size-4 shrink-0 text-accent-text" aria-hidden />
          {tr('Menyimpan akan menggantikan perubahan terjadwal.')}
        </p>
      ) : null}

      <div
        aria-live="polite"
        className="flex min-h-24 flex-col gap-4 rounded-control border border-line-subtle bg-bg/40 p-4"
      >
        {unchanged || !normalized ? (
          <p className="text-dense text-ink-3">
            {normalized
              ? tr('Ubah jam di atas untuk melihat pratinjau perubahan.')
              : tr('Lengkapi keempat jam untuk melihat pratinjau.')}
          </p>
        ) : preview.isError && settled ? (
          <ErrorState message={preview.error.message} onRetry={() => preview.refetch()} />
        ) : !p ? (
          <p className="flex items-center gap-2 text-dense text-ink-2">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            {tr('Menghitung pratinjau')}
          </p>
        ) : plan && strip && text ? (
          <>
            <ScheduleStrip
              from={strip.from}
              to={strip.to}
              rows={strip.rows}
              transitionStart={plan.transition.start}
              description={`${text.lead} ${text.transition} ${text.after}`}
            />
            <PlanSentences text={text} />
          </>
        ) : (
          <p className="text-dense text-ink-2">
            {tr('Perbaiki jam yang ditandai merah untuk melihat pratinjau.')}
          </p>
        )}
      </div>

      {generalError ? (
        <p role="alert" className="flex items-center gap-1.5 text-dense text-st-breakdown">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {generalError}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="ghost"
          disabled={sameInput(form, derived.latest) || save.isPending}
          onClick={() => {
            setForm(derived.latest)
            setBlurred({})
          }}
        >
          <RotateCcw />
          {tr('Atur ulang')}
        </Button>
        <Button disabled={!canSave} onClick={() => setConfirmOpen(true)}>
          {tr('Simpan')}
        </Button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={(o) => !save.isPending && setConfirmOpen(o)}>
        <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="text-section font-semibold text-ink">
              {tr('Simpan jadwal shift baru?')}
            </DialogTitle>
            <DialogDescription className="text-ui text-ink-2">
              {tr('Target produksi tetap per shift. Data lama tidak berubah.')}
            </DialogDescription>
          </DialogHeader>
          {text ? (
            <div className="rounded-control border border-line bg-surface-1 p-3">
              <PlanSentences text={text} />
            </div>
          ) : null}
          {hasPending ? (
            <p className="text-dense text-ink-2">{tr('Menyimpan akan menggantikan perubahan terjadwal.')}</p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" disabled={save.isPending} onClick={() => setConfirmOpen(false)}>
              {tr('Batal')}
            </Button>
            <Button
              disabled={save.isPending || !plan || !normalized}
              onClick={() =>
                plan &&
                normalized &&
                save.mutate({
                  ...normalized,
                  expectTransitionStart: plan.transition.start,
                  expectScheduledId: hasPending ? (derived.pending?.id ?? null) : null,
                })
              }
            >
              {save.isPending ? tr('Menyimpan') : tr('Simpan jadwal')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  )
}

// ---------------------------------------------------------------- riwayat

const STATUS: Record<ShiftVersionStatus, { label: string; icon: LucideIcon; className: string }> = {
  active: { label: 'Berlaku', icon: CircleCheck, className: 'text-st-operating' },
  transition: { label: 'Shift transisi berjalan', icon: ArrowRightLeft, className: 'text-accent-text' },
  scheduled: { label: 'Terjadwal', icon: CalendarClock, className: 'text-accent-text' },
  past: { label: 'Lama', icon: History, className: 'text-ink-3' },
  cancelled: { label: 'Dibatalkan', icon: Ban, className: 'text-ink-3' },
}

function HistorySection({ versions }: { versions: ShiftVersionRow[] }) {
  const onlyInitial = versions.length === 1 && versions[0]?.effectiveFrom === null
  return (
    <Section title={tr('Riwayat')}>
      <div className="overflow-x-auto rounded-control border border-line">
        <table className="w-full text-dense">
          {onlyInitial ? (
            <caption className="caption-bottom border-t border-line-subtle px-3 py-2.5 text-left text-dense text-ink-3">
              {tr('Belum pernah diubah, masih jadwal awal.')}
            </caption>
          ) : null}
          <thead className="bg-surface-2 text-left text-label text-ink-2">
            <tr>
              <th className="px-3 py-2 font-medium">{tr('Berlaku mulai')}</th>
              <th className="px-3 py-2 font-medium">{trData('Shift Siang')}</th>
              <th className="px-3 py-2 font-medium">{trData('Shift Malam')}</th>
              <th className="px-3 py-2 font-medium">ISHOMA</th>
              <th className="px-3 py-2 font-medium">{tr('Oleh')}</th>
              <th className="px-3 py-2 font-medium">{tr('Kapan')}</th>
              <th className="px-3 py-2 font-medium">{tr('Status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {versions.map((v) => {
              const s = STATUS[v.status]
              const Icon = s.icon
              return (
                <tr key={v.id} className={cn(v.status === 'cancelled' && 'text-ink-3')}>
                  <td className={cn('px-3 py-2 tabular-nums', v.status !== 'cancelled' && 'text-ink')}>
                    {v.effectiveFrom ? fmtDateTime(v.effectiveFrom) : tr('Sejak awal')}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{fmtClock(v.dsStart)}</td>
                  <td className="px-3 py-2 tabular-nums">{fmtClock(v.nsStart)}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {fmtClock(v.dsIshomaStart)} / {fmtClock(v.nsIshomaStart)}
                  </td>
                  <td className="px-3 py-2">{v.createdByName ?? tr('Bawaan')}</td>
                  <td className="px-3 py-2 tabular-nums text-ink-2">{fmtDateTime(v.createdAt)}</td>
                  <td className="px-3 py-2">
                    <span className={cn('inline-flex items-center gap-1.5 font-medium', s.className)}>
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {tr(s.label)}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

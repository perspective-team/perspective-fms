'use client'

import { fmtNumber } from '@fms/domain'
import type { AttendanceStatus } from '@fms/shared'
import {
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  type LucideIcon,
  UserRoundPlus,
  Users,
  X,
} from 'lucide-react'
import { Badge } from '@/components/live/status-badge'
import { Skeleton } from '@/components/states/states'
import {
  ATTENDANCE_FILTER_LABEL,
  ATTENDANCE_STATUS_LABEL,
  type AttendanceFilter,
  type AttendanceSummary,
  lateText,
} from '@/lib/attendance'
import { tr } from '@/lib/i18n'
import type { Tone } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Ikon + warna token per status kehadiran (selalu bersama teks, bukan warna saja). */
export const STATUS_META: Record<AttendanceStatus, { icon: LucideIcon; text: string; tone: Tone }> = {
  on_time: { icon: CircleCheck, text: 'text-st-operating', tone: 'operating' },
  late: { icon: Clock, text: 'text-st-delay', tone: 'delay' },
  not_yet: { icon: CircleDashed, text: 'text-ink-2', tone: 'neutral' },
  absent: { icon: CircleX, text: 'text-st-breakdown', tone: 'breakdown' },
  off_schedule: { icon: UserRoundPlus, text: 'text-st-standby', tone: 'standby' },
}

export function StatusCell({
  status,
  lateMin,
  fixed,
}: {
  status: AttendanceStatus
  lateMin: number | null
  fixed?: boolean
}) {
  const m = STATUS_META[status]
  return (
    // min-w-40: label kehadiran lebih panjang ("Terlambat 12 mnt") dari status unit
    <Badge tone={m.tone} icon={m.icon} fixed={fixed} className={fixed ? 'min-w-40 text-dense' : 'text-dense'}>
      {ATTENDANCE_STATUS_LABEL[status]}
      {status === 'late' && lateMin !== null ? (
        <span className="tabular font-semibold"> {lateText(lateMin)}</span>
      ) : null}
    </Badge>
  )
}

type Card = { key: AttendanceFilter; icon: LucideIcon; iconClass: string; value: number; sub: string }

export function AttendanceCards({
  summary,
  crew,
  active,
  onToggle,
}: {
  summary: AttendanceSummary
  crew: string
  active: AttendanceFilter | null
  onToggle: (f: AttendanceFilter) => void
}) {
  const cards: Card[] = [
    {
      key: 'scheduled',
      icon: Users,
      iconClass: 'text-ink-2',
      value: summary.scheduled,
      sub: tr('Crew {0}', crew),
    },
    {
      key: 'on_time',
      icon: CircleCheck,
      iconClass: STATUS_META.on_time.text,
      value: summary.onTime,
      sub: tr('Login paling lambat 15 menit'),
    },
    {
      key: 'late',
      icon: Clock,
      iconClass: STATUS_META.late.text,
      value: summary.late,
      sub: tr('Login lewat 15 menit'),
    },
    {
      key: 'missing',
      icon: summary.absent > 0 ? CircleX : CircleDashed,
      iconClass: summary.absent > 0 ? STATUS_META.absent.text : STATUS_META.not_yet.text,
      value: summary.notYet + summary.absent,
      sub: tr('{0} belum, {1} tidak hadir', fmtNumber(summary.notYet), fmtNumber(summary.absent)),
    },
    {
      key: 'off_schedule',
      icon: UserRoundPlus,
      iconClass: STATUS_META.off_schedule.text,
      value: summary.offSchedule,
      sub: tr('Pengganti dan crew lain'),
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {cards.map((c) => {
        const Icon = c.icon
        const on = active === c.key
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(c.key)}
            className={cn(
              'flex flex-col items-start gap-1 rounded-control border p-3 text-left transition-colors',
              on ? 'border-accent-line bg-surface-3' : 'border-line bg-surface-1 hover:bg-surface-2',
            )}
          >
            <span className="flex items-center gap-1.5 text-dense text-ink-2">
              <Icon className={cn('size-4 shrink-0', c.iconClass)} aria-hidden />
              {ATTENDANCE_FILTER_LABEL[c.key]}
            </span>
            <span className="stretch-condensed tabular text-kpi font-semibold text-ink">
              {fmtNumber(c.value)}
            </span>
            <span className="text-label text-ink-3">{c.sub}</span>
          </button>
        )
      })}
    </div>
  )
}

export function AttendanceCardsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {Array.from({ length: 5 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: daftar statis
        <Skeleton key={i} className="h-[92px]" />
      ))}
    </div>
  )
}

export function FilterChip({ filter, onClear }: { filter: AttendanceFilter; onClear: () => void }) {
  const label = ATTENDANCE_FILTER_LABEL[filter]
  return (
    <span className="inline-flex h-7 items-center gap-1 self-start rounded-sign border border-accent-line/60 bg-surface-3 pr-1 pl-2.5 text-dense text-ink">
      {tr('Filter: {0}', label)}
      <button
        type="button"
        onClick={onClear}
        aria-label={tr('Hapus filter {0}', label)}
        className="flex size-5 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  )
}

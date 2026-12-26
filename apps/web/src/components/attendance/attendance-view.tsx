'use client'

import { siteDate } from '@fms/domain'
import type { ShiftCode } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, Search, UserCheck, X } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { DateField } from '@/components/ui/date-field'
import { api } from '@/lib/api'
import {
  ATTENDANCE_FILTER_LABEL,
  type AttendanceFilter,
  matchesFilter,
  matchesSearch,
  type AttendanceView as View,
} from '@/lib/attendance'
import { tr } from '@/lib/i18n'
import { useEventRefetch } from '@/lib/live/event-refetch'
import { siteNow } from '@/lib/live/store'
import { failed } from '@/lib/query-client'
import { useSitePath, useSiteRouter } from '@/lib/site-router'
import { useMounted } from '@/lib/use-mounted'
import { cn } from '@/lib/utils'
import { AttendanceCards, AttendanceCardsSkeleton, FilterChip } from './attendance-cards'
import { AttendanceDrawer } from './attendance-drawer'
import { AttendanceTable } from './attendance-table'

const SHIFT_BUTTONS: { code: ShiftCode }[] = [{ code: 'DS' }, { code: 'NS' }]

export function AttendanceView() {
  const router = useSiteRouter()
  const path = useSitePath()
  const params = useSearchParams()
  const date = params.get('date')
  const shift = params.get('shift')
  const op = params.get('op')
  const [filter, setFilter] = useState<AttendanceFilter | null>(null)
  const [q, setQ] = useState('')

  const query = useMemo(() => {
    const p = new URLSearchParams()
    if (date) p.set('date', date)
    if (shift) p.set('shift', shift)
    return p.toString()
  }, [date, shift])

  const view = useQuery({
    queryKey: ['attendance', query],
    queryFn: () => api<View>(`/api/attendance${query ? `?${query}` : ''}`),
    // Belum hadir jadi Tidak hadir saat shift berganti walau tanpa event
    refetchInterval: 60_000,
  })
  const qc = useQueryClient()
  useEventRefetch('fms:operator', () => {
    void view.refetch()
    void qc.invalidateQueries({ queryKey: ['attendance-operator'] })
  })

  const d = view.data
  // shift yang sedang dilihat (dari server) jadi dasar pilihan tanggal/shift
  const today = useMounted() ? siteDate(siteNow()) : ''
  const curDate = d?.shift.date ?? date ?? today
  const curShift = (d?.shift.code ?? shift ?? 'DS') as ShiftCode
  const viewingOther = Boolean(date || shift)
  const shiftQuery = `date=${curDate}&shift=${curShift}`

  const go = (next: { date?: string; shift?: string; op?: string | null }) => {
    const p = new URLSearchParams()
    const nd = next.date ?? curDate
    const ns = next.shift ?? curShift
    p.set('date', nd)
    p.set('shift', ns)
    const o = next.op === undefined ? op : next.op
    if (o) p.set('op', o)
    router.replace(`/attendance?${p.toString()}`, { scroll: false })
  }
  const openOp = (id: string | null) => {
    const p = new URLSearchParams(params.toString())
    if (id) p.set('op', id)
    else p.delete('op')
    const s = p.toString()
    router.replace(s ? `/attendance?${s}` : '/attendance', { scroll: false })
  }

  const rows = useMemo(
    () => (d?.rows ?? []).filter((r) => (filter ? matchesFilter(r, filter) : true) && matchesSearch(r, q)),
    [d, filter, q],
  )
  const scheduledRows = rows.filter((r) => r.scheduled)
  const offRows = rows.filter((r) => !r.scheduled)
  const clearAll = () => {
    setFilter(null)
    setQ('')
  }

  return (
    <PageBody>
      <PageHeader
        title={tr('Kehadiran')}
        description={tr(
          'Siapa yang terjadwal, sudah login, terlambat, dan belum hadir per shift. Klik baris untuk rincian sesi, P2H, dan HM.',
        )}
        actions={
          <Button asChild>
            <a href={path(`/api/attendance/export?date=${curDate}`)} download>
              <FileSpreadsheet /> Export Excel
            </a>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 text-dense text-ink-2">
          <span aria-hidden>{tr('Tanggal')}</span>
          <DateField
            label={tr('Tanggal')}
            value={curDate}
            max={today || undefined}
            onChange={(date) => go({ date })}
            className="h-8 w-40 text-dense"
          />
        </div>
        <fieldset className="flex gap-1">
          <legend className="sr-only">{tr('Shift')}</legend>
          {SHIFT_BUTTONS.map((s) => (
            <button
              key={s.code}
              type="button"
              aria-pressed={curShift === s.code}
              onClick={() => go({ shift: s.code })}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                curShift === s.code
                  ? 'border-accent-line/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {s.code === 'DS' ? tr('Shift Siang') : tr('Shift Malam')}
            </button>
          ))}
        </fieldset>
        {d ? (
          <span className="rounded-sign border border-line px-2 py-1 text-dense text-ink-2">
            {tr('Crew {0}', d.shift.crew)}
          </span>
        ) : null}
        {viewingOther ? (
          <button
            type="button"
            onClick={() => router.replace('/attendance', { scroll: false })}
            className="h-8 px-2 text-dense text-accent-text hover:underline"
          >
            {tr('Shift berjalan')}
          </button>
        ) : null}
        <div className="relative ml-auto w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr('Cari nama atau NIK')}
            aria-label={tr('Cari nama atau NIK')}
            className="h-8 w-full rounded-control border border-line bg-surface-2 pr-8 pl-8 text-dense text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {q ? (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label={tr('Hapus pencarian')}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-sign text-ink-2 hover:bg-surface-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {view.isPending ? (
        <>
          <AttendanceCardsSkeleton />
          <LoadingRows rows={8} />
        </>
      ) : failed(view) ? (
        <ErrorState
          title={tr('Kehadiran belum bisa dimuat')}
          message={view.error.message}
          onRetry={() => void view.refetch()}
        />
      ) : d && d.rows.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title={tr('Belum ada jadwal untuk shift ini')}
          description={tr(
            'Operator terjadwal diambil dari roster unit di Master Data. Pilih tanggal atau shift lain.',
          )}
        />
      ) : d ? (
        <>
          <AttendanceCards
            summary={d.summary}
            crew={d.shift.crew}
            active={filter}
            onToggle={(f) => setFilter((cur) => (cur === f ? null : f))}
          />
          {filter ? <FilterChip filter={filter} onClear={() => setFilter(null)} /> : null}

          {rows.length === 0 ? (
            <EmptyState
              icon={Search}
              title={tr('Tidak ada operator yang cocok')}
              description={
                filter
                  ? tr(
                      'Filter {0} dan kata cari tidak cocok dengan operator mana pun.',
                      ATTENDANCE_FILTER_LABEL[filter],
                    )
                  : tr('Kata cari tidak cocok dengan nama atau NIK operator mana pun.')
              }
              action={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  {tr('Hapus filter')}
                </Button>
              }
            />
          ) : (
            <>
              {scheduledRows.length > 0 ? (
                <AttendanceTable
                  rows={scheduledRows}
                  label={tr('Operator terjadwal')}
                  selected={op}
                  onOpen={openOp}
                />
              ) : null}
              {offRows.length > 0 ? (
                <section className="flex flex-col gap-2" aria-label={tr('Di luar jadwal')}>
                  <div>
                    <h2 className="text-section font-semibold text-ink">{tr('Di luar jadwal')}</h2>
                    <p className="text-dense text-ink-2">
                      {tr(
                        'Operator cadangan crew ini tampil sebagai Pengganti, operator crew lain sebagai Di luar jadwal.',
                      )}
                    </p>
                  </div>
                  <AttendanceTable
                    rows={offRows}
                    label={tr('Di luar jadwal')}
                    selected={op}
                    onOpen={openOp}
                  />
                </section>
              ) : null}
            </>
          )}
        </>
      ) : null}

      <AttendanceDrawer operatorId={op} query={d ? shiftQuery : query} onClose={() => openOp(null)} />
    </PageBody>
  )
}

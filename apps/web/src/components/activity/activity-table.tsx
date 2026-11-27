'use client'

import { fmtDate, fmtTimeSec, tzLabel } from '@fms/domain'
import {
  ChevronDown,
  LogIn,
  LogOut,
  type LucideIcon,
  PencilLine,
  ShieldX,
  TabletSmartphone,
} from 'lucide-react'
import { Fragment, useState } from 'react'
import { Badge } from '@/components/live/status-badge'
import {
  type ActivityItem,
  type ActivityKind,
  actionLabel,
  activityDetail,
  dataEntries,
  deviceLabel,
  ipLabel,
  KIND_LABEL,
  roleLabel,
} from '@/lib/activity'
import { tr } from '@/lib/i18n'
import type { Tone } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Ikon + warna per jenis (selalu bersama teks, bukan warna saja). */
const KIND_META: Record<ActivityKind, { icon: LucideIcon; tone: Tone }> = {
  login: { icon: LogIn, tone: 'operating' },
  logout: { icon: LogOut, tone: 'neutral' },
  login_failed: { icon: ShieldX, tone: 'breakdown' },
  change: { icon: PencilLine, tone: 'info' },
  tablet_in: { icon: TabletSmartphone, tone: 'standby' },
  tablet_out: { icon: TabletSmartphone, tone: 'neutral' },
}

export function ActivityTable({ items }: { items: ActivityItem[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const th = 'border-b border-line bg-surface-1 px-3 py-2 font-medium whitespace-nowrap'
  return (
    <div className="overflow-x-auto rounded-control border border-line bg-surface-1">
      <table aria-label={tr('Log aktivitas')} className="w-full border-separate border-spacing-0 text-dense">
        <thead className="sticky top-0 z-10 text-left text-label text-ink-2">
          <tr>
            <th scope="col" className={th}>
              {tr('Waktu ({0})', tzLabel())}
            </th>
            <th scope="col" className={th}>
              {tr('Jenis')}
            </th>
            <th scope="col" className={th}>
              {tr('Pengguna')}
            </th>
            <th scope="col" className={th}>
              {tr('Aksi')}
            </th>
            <th scope="col" className={th}>
              {tr('Detail')}
            </th>
            <th scope="col" className={th}>
              IP
            </th>
            <th scope="col" className={th}>
              {tr('Perangkat')}
            </th>
            <th scope="col" className={th}>
              <span className="sr-only">{tr('Rincian')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const m = KIND_META[it.kind]
            const isOpen = open.has(it.id)
            const entries = dataEntries(it.data)
            const canOpen = entries.length > 0 || !!it.ua
            const detail = activityDetail(it)
            const device = deviceLabel(it.ua)
            const td = cn('border-b border-line-subtle px-3 py-2 align-top', isOpen && 'bg-surface-2')
            const rowId = `activity-${it.id}`
            return (
              <Fragment key={it.id}>
                <tr className="group">
                  <td className={cn(td, 'whitespace-nowrap')}>
                    <span className="block tabular text-ink">{fmtTimeSec(it.at)}</span>
                    <span className="block text-label text-ink-3">{fmtDate(it.at)}</span>
                  </td>
                  <td className={td}>
                    <Badge tone={m.tone} icon={m.icon} className="text-dense">
                      {KIND_LABEL[it.kind]}
                    </Badge>
                  </td>
                  <td className={cn(td, 'min-w-40')}>
                    {it.actor ? (
                      <>
                        <span className="block font-medium text-ink">{it.actor.name ?? it.actor.id}</span>
                        {/* tanpa nama (mis. `cli` dari make user-add): username sudah di baris atas */}
                        {it.actor.name ? (
                          <span className="block text-label text-ink-3">
                            {it.actor.id}
                            {it.actor.role ? `, ${roleLabel(it.actor.role)}` : ''}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-ink-3">{tr('Tidak dikenal')}</span>
                    )}
                  </td>
                  <td className={cn(td, 'min-w-48 text-ink')}>{actionLabel(it.action)}</td>
                  <td className={cn(td, 'max-w-72 text-ink-2')}>
                    <span className="line-clamp-2 wrap-anywhere" title={detail || undefined}>
                      {detail || '-'}
                    </span>
                  </td>
                  <td className={cn(td, 'whitespace-nowrap tabular text-ink-2')}>{ipLabel(it.ip) || '-'}</td>
                  <td className={cn(td, 'whitespace-nowrap text-ink-2')}>{device || '-'}</td>
                  <td className={cn(td, 'w-10 text-right')}>
                    {canOpen ? (
                      <button
                        type="button"
                        onClick={() => toggle(it.id)}
                        aria-expanded={isOpen}
                        aria-controls={rowId}
                        aria-label={isOpen ? tr('Tutup rincian') : tr('Lihat rincian')}
                        className="flex size-8 items-center justify-center rounded-control text-ink-2 hover:bg-surface-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-line"
                      >
                        <ChevronDown
                          className={cn(
                            'size-4 transition-transform motion-reduce:transition-none',
                            isOpen && 'rotate-180',
                          )}
                          aria-hidden
                        />
                      </button>
                    ) : null}
                  </td>
                </tr>
                {isOpen ? (
                  <tr id={rowId}>
                    <td colSpan={8} className="border-b border-line-subtle bg-surface-2 px-3 pt-1 pb-3">
                      <dl className="grid grid-cols-[minmax(7rem,max-content)_1fr] gap-x-4 gap-y-1 text-label">
                        <dt className="text-ink-3">{tr('Kode aksi')}</dt>
                        <dd className="font-mono text-ink-2">{it.action}</dd>
                        {entries.map(([k, v]) => (
                          <Fragment key={k}>
                            <dt className="text-ink-3">{k}</dt>
                            <dd className="font-mono text-ink wrap-anywhere">{v}</dd>
                          </Fragment>
                        ))}
                        {it.ua ? (
                          <>
                            <dt className="text-ink-3">User agent</dt>
                            <dd className="font-mono text-ink-2 wrap-anywhere">{it.ua}</dd>
                          </>
                        ) : null}
                      </dl>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

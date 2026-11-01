'use client'

import { fmtTime } from '@fms/domain'
import { CircleAlert, Flag, MapPin, MessageSquare, Truck } from 'lucide-react'
import { tr } from '@/lib/i18n'
import { type FeedItem, useLive } from '@/lib/live/store'
import { cn } from '@/lib/utils'

const KIND_ICON = {
  cycle: Truck,
  zone: MapPin,
  alert: CircleAlert,
  message: MessageSquare,
  status: Flag,
} as const

export function EventFeed({ geofenceName }: { geofenceName: (id: string) => string }) {
  const feed = useLive((s) => s.feed)
  const select = useLive((s) => s.select)

  return (
    <section aria-label={tr('Feed kejadian')} className="flex h-full flex-col overflow-hidden">
      <header className="flex items-baseline gap-2 border-b border-line px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Kejadian terbaru')}</h2>
        <span className="text-label text-ink-3">{tr('Pilih unit di peta untuk lihat detail')}</span>
      </header>
      {feed.length === 0 ? (
        <p className="p-4 text-ui text-ink-2">
          {tr(
            'Belum ada kejadian sejak halaman dibuka. Ritase selesai, alert, dan unit keluar masuk area kerja akan muncul di sini.',
          )}
        </p>
      ) : (
        <ol className="min-h-0 flex-1 divide-y divide-line-subtle overflow-y-auto" aria-live="polite">
          {feed.map((f: FeedItem) => {
            const Icon = KIND_ICON[f.kind]
            const title =
              f.kind === 'zone' ? f.title.replace(/(GF-[A-Z0-9-]+)/, (m) => geofenceName(m)) : f.title
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => f.unitId && select(f.unitId)}
                  className="grid w-full grid-cols-[18px_1fr_auto] items-start gap-2.5 px-4 py-2.5 text-left hover:bg-surface-2"
                >
                  <Icon
                    aria-hidden
                    className={cn(
                      'mt-0.5 size-4',
                      f.kind === 'alert'
                        ? f.severity === 'critical'
                          ? 'text-st-breakdown'
                          : f.severity === 'warning'
                            ? 'text-sev-serious'
                            : 'text-ink-2'
                        : f.kind === 'cycle'
                          ? 'text-st-operating'
                          : 'text-ink-3',
                    )}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-dense text-ink">{title}</span>
                    {f.detail ? <span className="truncate text-label text-ink-2">{f.detail}</span> : null}
                  </span>
                  <time className="tabular text-label text-ink-3" dateTime={f.ts}>
                    {fmtTime(f.ts)}
                  </time>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

'use client'

import { fmtTime } from '@fms/domain'
import { ChevronRight, CircleAlert, Flag, MapPin, MessageSquare, Truck } from 'lucide-react'
import { createElement, useEffect, useRef } from 'react'
import { toast } from 'sonner'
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

/** Kejadian sepi yang belum ditoast di tempat lain (alert & pesan sudah dihandle AlertToaster). */
const TOAST_KINDS = new Set<FeedItem['kind']>(['cycle', 'zone', 'status'])

function zoneTitle(f: FeedItem, geofenceName: (id: string) => string) {
  return f.kind === 'zone' ? f.title.replace(/(GF-[A-Z0-9-]+)/, (m) => geofenceName(m)) : f.title
}

/**
 * Saat panel kejadian diciutkan, kejadian baru yang masuk muncul sebagai toast.
 * Feed yang sudah ada saat mount tidak ditoast (hanya yang benar benar baru).
 */
export function FeedToaster({
  enabled,
  geofenceName,
}: {
  enabled: boolean
  geofenceName: (id: string) => string
}) {
  const seen = useRef<Set<string>>(new Set())
  const enabledRef = useRef(enabled)
  const gfRef = useRef(geofenceName)
  enabledRef.current = enabled
  gfRef.current = geofenceName

  useEffect(() => {
    for (const f of useLive.getState().feed) seen.current.add(f.id) // seed backlog
    const select = useLive.getState().select
    return useLive.subscribe((s, prev) => {
      if (s.feed === prev.feed) return
      const fresh = s.feed.filter((f) => !seen.current.has(f.id)).reverse() // lama -> baru
      for (const f of fresh) {
        seen.current.add(f.id)
        if (!enabledRef.current || !TOAST_KINDS.has(f.kind)) continue
        toast(zoneTitle(f, gfRef.current), {
          icon: createElement(KIND_ICON[f.kind], { className: 'size-4 text-ink-2', 'aria-hidden': true }),
          description: f.detail ?? undefined,
          ...(f.unitId ? { action: { label: tr('Lihat'), onClick: () => select(f.unitId) } } : {}),
        })
      }
      // ponytail: seen tumbuh sepanjang sesi; pangkas ke feed aktif kalau membengkak
      if (seen.current.size > 400) seen.current = new Set(s.feed.map((f) => f.id))
    })
  }, [])
  return null
}

export function EventFeed({
  geofenceName,
  onCollapse,
}: {
  geofenceName: (id: string) => string
  onCollapse: () => void
}) {
  const feed = useLive((s) => s.feed)
  const select = useLive((s) => s.select)

  return (
    <section aria-label={tr('Feed kejadian')} className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Kejadian terbaru')}</h2>
        <span className="min-w-0 flex-1 truncate text-label text-ink-3">
          {tr('Pilih unit di peta untuk lihat detail')}
        </span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label={tr('Ciutkan kejadian terbaru')}
          className="flex size-8 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <ChevronRight className="size-4" />
        </button>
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

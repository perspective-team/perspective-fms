'use client'

import { fmtTimeSec } from '@fms/domain'
import { ChevronRight, CircleAlert, Flag, LogIn, LogOut, MapPin, MessageSquare, Truck, X } from 'lucide-react'
import { memo, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/live/status-badge'
import { tr } from '@/lib/i18n'
import {
  feedPriority,
  PRIORITIES,
  PRIORITY_DOT,
  PRIORITY_LABEL,
  PRIORITY_TONE,
  type Priority,
} from '@/lib/live/priority'
import { type FeedItem, useLive } from '@/lib/live/store'
import { useStored } from '@/lib/use-stored'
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
// tiap toast tampil penuh 5 detik; Toaster menampung cukup banyak supaya yang lama tidak tergeser
const TOAST_MS = 5000

/** Penanda warna kejadian (toast & feed): selalu bareng ikon, tidak cuma warna. */
type Tone = 'good' | 'load' | 'dump' | 'danger' | 'warn' | 'neutral'
const TONE: Record<Tone, { bar: string; icon: string }> = {
  good: { bar: 'bg-st-operating', icon: 'text-st-operating' },
  load: { bar: 'bg-gf-loading', icon: 'text-gf-loading' },
  dump: { bar: 'bg-gf-dumping', icon: 'text-gf-dumping' },
  danger: { bar: 'bg-st-breakdown', icon: 'text-st-breakdown' },
  warn: { bar: 'bg-sev-serious', icon: 'text-sev-serious' },
  neutral: { bar: 'bg-ink-3', icon: 'text-ink-2' },
}

export type GeofenceType = (id: string) => string | undefined

function toneOf(f: FeedItem, geofenceType: GeofenceType): Tone {
  if (f.kind === 'cycle') return 'good'
  if (f.kind === 'alert')
    return f.severity === 'critical' ? 'danger' : f.severity === 'warning' ? 'warn' : 'neutral'
  if (f.kind !== 'zone' || !f.geofenceId) return 'neutral'
  switch (geofenceType(f.geofenceId)) {
    case 'loading':
      return 'load'
    case 'dumping':
      return 'dump'
    case 'restricted':
      return 'danger'
    case 'speed_zone':
      return 'warn'
    default:
      return 'neutral'
  }
}

function iconOf(f: FeedItem) {
  if (f.kind === 'zone' && f.dir) return f.dir === 'enter' ? LogIn : LogOut
  return KIND_ICON[f.kind]
}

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
  geofenceType,
}: {
  enabled: boolean
  geofenceName: (id: string) => string
  geofenceType: GeofenceType
}) {
  const seen = useRef<Set<string>>(new Set())
  const enabledRef = useRef(enabled)
  const gfRef = useRef(geofenceName)
  const gfTypeRef = useRef(geofenceType)
  enabledRef.current = enabled
  gfRef.current = geofenceName
  gfTypeRef.current = geofenceType

  useEffect(() => {
    for (const f of useLive.getState().feed) seen.current.add(f.id) // seed backlog
    const select = useLive.getState().select
    return useLive.subscribe((s, prev) => {
      if (s.feed === prev.feed) return
      const fresh = s.feed.filter((f) => !seen.current.has(f.id)).reverse() // lama -> baru
      for (const f of fresh) {
        seen.current.add(f.id)
        if (!enabledRef.current || !TOAST_KINDS.has(f.kind)) continue
        const title = zoneTitle(f, gfRef.current)
        const tone = toneOf(f, gfTypeRef.current)
        const unitId = f.unitId
        toast.custom(
          (id) => (
            <FeedToast
              item={f}
              title={title}
              tone={tone}
              onOpen={
                unitId
                  ? () => {
                      select(unitId)
                      toast.dismiss(id)
                    }
                  : undefined
              }
              onClose={() => toast.dismiss(id)}
            />
          ),
          // kanan atas, di bawah pil feed: kanan bawah dipakai kontrol peta
          { position: 'top-right', duration: TOAST_MS },
        )
      }
      // ponytail: seen tumbuh sepanjang sesi; pangkas ke feed aktif kalau membengkak
      if (seen.current.size > 400) seen.current = new Set(s.feed.map((f) => f.id))
    })
  }, [])
  return null
}

/** Toast kejadian: seluruh kartu bisa diklik untuk lihat unit, tombol X cuma menutup. */
function FeedToast({
  item,
  title,
  tone,
  onOpen,
  onClose,
}: {
  item: FeedItem
  title: string
  tone: Tone
  onOpen?: () => void
  onClose: () => void
}) {
  const Icon = iconOf(item)
  return (
    <div className="relative w-[356px] overflow-hidden rounded-float border border-line bg-surface-2 font-sans text-ink shadow-float">
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', TONE[tone].bar)} />
      <button
        type="button"
        onClick={onOpen}
        disabled={!onOpen}
        className="flex w-full items-start gap-3 p-3 pr-10 pl-4 text-left enabled:hover:bg-surface-3"
      >
        <Icon className={cn('mt-0.5 size-4 shrink-0', TONE[tone].icon)} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-dense font-medium">{title}</span>
            <time className="tabular shrink-0 text-label text-ink-2" dateTime={item.ts}>
              {fmtTimeSec(item.ts)}
            </time>
          </span>
          {item.detail && <span className="mt-0.5 block text-dense text-ink-2">{item.detail}</span>}
        </span>
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={tr('Tutup notifikasi')}
        className="absolute top-2 right-2 rounded-control p-1 text-ink-2 hover:bg-surface-3 hover:text-ink"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  )
}

export function EventFeed({
  geofenceName,
  geofenceType,
  onCollapse,
}: {
  geofenceName: (id: string) => string
  geofenceType: GeofenceType
  onCollapse: () => void
}) {
  const feed = useLive((s) => s.feed)
  const select = useLive((s) => s.select)
  const [stored, setFilter] = useStored<Priority | 'all'>('fms:feed-priority', 'all')
  const filter = (PRIORITIES as readonly string[]).includes(stored) ? stored : 'all'
  // prioritas dihitung sekali per perubahan feed, bukan per render baris
  const rows = useMemo(() => feed.map((f) => ({ f, p: feedPriority(f, geofenceType) })), [feed, geofenceType])
  const counts = useMemo(() => {
    const c: Partial<Record<Priority, number>> = {}
    for (const r of rows) c[r.p] = (c[r.p] ?? 0) + 1
    return c
  }, [rows])
  const visible = filter === 'all' ? rows : rows.filter((r) => r.p === filter)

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
      <fieldset className="flex flex-wrap gap-1 border-b border-line px-4 py-2">
        <legend className="sr-only">{tr('Filter prioritas')}</legend>
        {(['all', ...PRIORITIES] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={filter === p}
            onClick={() => setFilter(p)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-control border px-2 text-label',
              filter === p
                ? 'border-accent-line/60 bg-surface-3 text-ink'
                : 'border-line text-ink-2 hover:bg-surface-2',
            )}
          >
            {p !== 'all' ? (
              <span aria-hidden className={cn('size-1.5 rounded-full', PRIORITY_DOT[p])} />
            ) : null}
            {p === 'all' ? tr('Semua') : PRIORITY_LABEL[p]}
            <span className="tabular text-ink-3">{p === 'all' ? rows.length : (counts[p] ?? 0)}</span>
          </button>
        ))}
      </fieldset>
      {feed.length === 0 ? (
        <p className="p-4 text-ui text-ink-2">
          {tr(
            'Belum ada kejadian sejak halaman dibuka. Ritase selesai, alert, dan unit keluar masuk area kerja akan muncul di sini.',
          )}
        </p>
      ) : visible.length === 0 ? (
        <p className="p-4 text-ui text-ink-2">
          {tr('Belum ada kejadian dengan prioritas ini. Pilih Semua untuk melihat semua kejadian.')}
        </p>
      ) : (
        <ol className="min-h-0 flex-1 divide-y divide-line-subtle overflow-y-auto" aria-live="polite">
          {visible.map(({ f, p }) => (
            <FeedRow
              key={f.id}
              f={f}
              p={p}
              geofenceName={geofenceName}
              geofenceType={geofenceType}
              select={select}
            />
          ))}
        </ol>
      )}
    </section>
  )
}

/** Satu baris feed; memo supaya kejadian baru tidak merender ulang 80 baris lama. */
const FeedRow = memo(function FeedRow({
  f,
  p,
  geofenceName,
  geofenceType,
  select,
}: {
  f: FeedItem
  p: Priority
  geofenceName: (id: string) => string
  geofenceType: GeofenceType
  select: (id: string) => void
}) {
  const Icon = iconOf(f)
  return (
    <li>
      <button
        type="button"
        onClick={() => f.unitId && select(f.unitId)}
        className="grid w-full grid-cols-[18px_1fr_auto] items-start gap-2.5 px-4 py-2.5 text-left hover:bg-surface-2"
      >
        <Icon aria-hidden className={cn('mt-0.5 size-4', TONE[toneOf(f, geofenceType)].icon)} />
        <span className="flex min-w-0 flex-col">
          <span className="text-dense text-ink">{zoneTitle(f, geofenceName)}</span>
          {f.detail ? <span className="truncate text-label text-ink-2">{f.detail}</span> : null}
        </span>
        <span className="flex flex-col items-end gap-1">
          <Badge tone={PRIORITY_TONE[p]}>{PRIORITY_LABEL[p]}</Badge>
          <time className="tabular text-label text-ink-3" dateTime={f.ts}>
            {fmtTimeSec(f.ts)}
          </time>
        </span>
      </button>
    </li>
  )
})

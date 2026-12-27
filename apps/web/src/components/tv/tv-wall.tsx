'use client'

import type { TvSite } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Maximize } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { EmptyState, ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useAccountGuard } from '@/lib/use-account-guard'
import { fit, MAX_CARDS, restore, rotate, type Selection, setCount, toggleSite } from './selection'
import { POLL_MS, TvStage } from './tv-stage'

const STORE_KEY = 'fms.tv'
const ROTATE_MS = 15_000
/** Tanpa kabar dari server selama ini, angka di layar tidak boleh lagi terlihat seperti angka sekarang. */
const LOST_MS = 30_000

function useNow(everyMs: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(t)
  }, [everyMs])
  return now
}

/** Panggung 1920 x 1080 yang diperbesar mengikuti layar, jadi ukuran hurufnya sebanding di TV mana pun. */
function Stage({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1920, h: 1080, scale: 0 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const scale = Math.min(el.clientWidth / 1920, el.clientHeight / 1080)
      if (scale > 0) setSize({ w: el.clientWidth / scale, h: el.clientHeight / scale, scale })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden bg-bg">
      <div
        className="origin-top-left"
        style={{
          width: size.w,
          height: size.h,
          transform: `scale(${size.scale})`,
          visibility: size.scale ? undefined : 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  )
}

export function TvWall() {
  const query = useQuery({
    queryKey: ['sites', 'tv'],
    queryFn: () => api<{ sites: TvSite[] }>('/api/sites/tv'),
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  })
  useAccountGuard(query.error)
  const now = useNow(POLL_MS)
  const [picked, setPicked] = useState<Selection | null>(null)
  useEffect(() => {
    let raw: string | null = null
    try {
      raw = localStorage.getItem(STORE_KEY)
    } catch {}
    setPicked(restore(raw))
  }, [])

  const sites = query.data?.sites ?? []
  const all = sites.map((s) => s.id)
  const sel = fit(picked ?? restore(null), all)
  const choose = (next: Selection) => {
    setPicked(next)
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(next))
    } catch {}
  }

  // giliran tidak disimpan: yang disimpan cuma pilihan orang
  const ids = all.join()
  useEffect(() => {
    if (!sel.auto) return
    const t = setInterval(() => {
      const list = ids.split(',')
      setPicked((p) => p && rotate(fit(p, list), list))
    }, ROTATE_MS)
    return () => clearInterval(t)
  }, [sel.auto, ids])

  const frame = useRef<HTMLDivElement>(null)
  const lost = query.data !== undefined && now - query.dataUpdatedAt > LOST_MS
  const ready = picked !== null && query.data !== undefined && !lost

  return (
    <main id="main" className="flex h-dvh flex-col overflow-hidden bg-bg text-ink">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-surface-1 px-4 py-2.5">
        <h1 className="text-section font-semibold">{tr('Sites overview')}</h1>
        {all.length > 1 ? (
          <>
            <Group label={tr('Kartu per layar')}>
              {Array.from({ length: Math.min(MAX_CARDS, all.length) }, (_, i) => i + 1).map((n) => (
                <Toggle key={n} on={sel.on.length === n} onClick={() => choose(setCount(sel, n, all))}>
                  {n}
                </Toggle>
              ))}
            </Group>
            <Group label={tr('Site yang tampil')}>
              {sites.map((s) => (
                <Toggle
                  key={s.id}
                  on={sel.on.includes(s.id)}
                  onClick={() => choose(toggleSite(sel, s.id, all))}
                >
                  {s.name}
                </Toggle>
              ))}
            </Group>
            <Toggle
              on={sel.auto}
              disabled={sel.on.length === all.length}
              onClick={() => choose({ ...sel, auto: !sel.auto })}
            >
              {tr('Bergantian')}
            </Toggle>
          </>
        ) : null}
        <div className="ml-auto flex gap-2">
          <Button asChild variant="ghost">
            <a href="/">{tr('Kembali|nav')}</a>
          </Button>
          <Button onClick={() => void frame.current?.requestFullscreen?.().catch(() => {})}>
            <Maximize aria-hidden />
            {tr('Layar penuh')}
          </Button>
        </div>
      </div>
      <div ref={frame} className="relative min-h-0 flex-1">
        {ready && sites.length > 0 ? (
          <Stage>
            <TvStage sites={sites} on={sel.on} auto={sel.auto} />
          </Stage>
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-bg p-6">
            {lost || (query.isError && !query.data) ? (
              <ErrorState
                title={tr('Layar terputus dari server')}
                message={tr('Dicoba lagi otomatis.')}
                onRetry={() => void query.refetch()}
              />
            ) : query.data && picked ? (
              <EmptyState
                title={tr('Akun ini belum punya akses ke site mana pun.')}
                description={tr('Minta admin memberi akses.')}
              />
            ) : (
              <div role="status" aria-busy="true" aria-label={tr('Memuat data')} className="size-full">
                <Skeleton className="size-full" />
              </div>
            )}
          </div>
        )}
      </div>
      <p className="px-4 py-2 text-center text-dense text-ink-2">
        {tr(
          'Garis tegak di batang produksi: posisi yang seharusnya sudah dicapai pada jam ini. Total dan alert selalu dari semua site. Tekan Esc untuk keluar dari layar penuh.',
        )}
      </p>
    </main>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-1.5">
      <legend className="float-left mr-1.5 text-dense text-ink-2">{label}</legend>
      {children}
    </fieldset>
  )
}

function Toggle({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={on ? 'border-accent-line bg-surface-3' : undefined}
    >
      {children}
    </Button>
  )
}

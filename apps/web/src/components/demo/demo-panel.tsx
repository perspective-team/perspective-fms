'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { CloudRain, Pause, Play, RotateCcw, Sun, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useLive } from '@/lib/live/store'
import { cn } from '@/lib/utils'

type Scenario = { id: string; title: string; kind: string; summary?: string; talking_point?: string }

const SPEEDS = [1, 2, 5, 10]

/** Buka/tutup Demo Panel: dipakai shortcut Ctrl+Shift+D dan tombol di Pengaturan > Demo. */
export const useDemoPanel = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}))

/** Panel demo (Ctrl+Shift+D): skenario, kecepatan simulasi, cuaca, reset. Hanya kalau DEMO_PANEL_ENABLED. */
export function DemoPanel() {
  const open = useDemoPanel((s) => s.open)
  const setOpen = useDemoPanel((s) => s.setOpen)
  const [running, setRunning] = useState<Record<string, number>>({})
  const clock = useLive((s) => s.clock)
  const weather = useLive((s) => s.weather)
  const scenarios = useQuery({
    queryKey: ['demo-scenarios'],
    queryFn: () => api<Scenario[]>('/api/demo/scenarios'),
    enabled: open,
    staleTime: Number.POSITIVE_INFINITY,
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        setOpen(!useDemoPanel.getState().open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  const err = (e: unknown) => toast.error(e instanceof ApiError ? e.message : tr('Perintah demo gagal'))
  const run = useMutation({
    mutationFn: (id: string) => api(`/api/demo/scenarios/${id}/run`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      setRunning((r) => ({ ...r, [id]: Date.now() }))
      toast.success(tr('{0} dijalankan', id))
    },
    onError: err,
  })
  const speed = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/api/demo/speed', { method: 'POST', json: body }),
    onError: err,
  })
  const wx = useMutation({
    mutationFn: (condition: string) => api('/api/demo/weather', { method: 'POST', json: { condition } }),
    onError: err,
  })
  const reset = useMutation({
    mutationFn: () => api<{ breakdowns: number }>('/api/demo/reset', { method: 'POST' }),
    onSuccess: () => {
      setRunning({})
      toast.success(tr('Kondisi awal dipulihkan'))
    },
    onError: err,
  })

  if (!open) return null
  return (
    <aside
      data-capture-hide
      aria-label="Demo Panel"
      className="fixed right-4 bottom-4 z-50 flex max-h-[80dvh] w-[380px] flex-col overflow-hidden rounded-float border border-accent-line/60 bg-surface-1 shadow-float"
    >
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <h2 className="text-section font-semibold text-ink">Demo Panel</h2>
          <p className="text-label text-ink-3">{tr('Ctrl+Shift+D untuk buka/tutup')}</p>
        </div>
        <button
          type="button"
          aria-label={tr('Tutup Demo Panel')}
          onClick={() => setOpen(false)}
          className="flex size-8 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="flex flex-col gap-3 border-b border-line p-4">
        <div className="flex items-center gap-1.5">
          <span className="w-20 text-dense text-ink-2">{tr('Simulasi')}</span>
          <Button
            size="icon-sm"
            variant="secondary"
            aria-label={clock?.paused ? tr('Lanjutkan') : tr('Jeda')}
            onClick={() => speed.mutate({ paused: !clock?.paused })}
          >
            {clock?.paused ? <Play /> : <Pause />}
          </Button>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={clock?.speed === s}
              onClick={() => speed.mutate({ speed: s, paused: false })}
              className={cn(
                'h-8 min-w-10 rounded-control border px-2 text-dense',
                clock?.speed === s
                  ? 'border-accent-line bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              x{s}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-20 text-dense text-ink-2">{tr('Cuaca')}</span>
          <Button
            size="sm"
            variant={weather === 'cerah' ? 'default' : 'secondary'}
            onClick={() => wx.mutate('cerah')}
          >
            <Sun /> {tr('Cerah')}
          </Button>
          <Button
            size="sm"
            variant={weather.startsWith('hujan') ? 'default' : 'secondary'}
            onClick={() => wx.mutate('hujan_lebat')}
          >
            <CloudRain /> {tr('Hujan')}
          </Button>
        </div>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-line-subtle overflow-y-auto">
        {(scenarios.data ?? []).map((s) => {
          const ran = running[s.id]
          return (
            <li key={s.id} className="flex items-start gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-dense font-semibold text-ink">
                  <span className="text-ink-3">{s.id}</span> {s.title}
                </p>
                {s.talking_point ? <p className="text-label text-ink-2">{s.talking_point}</p> : null}
                {ran ? (
                  <p className="text-label text-st-operating">{tr('Dijalankan, lihat peta & alert')}</p>
                ) : null}
              </div>
              <Button size="sm" variant="secondary" disabled={run.isPending} onClick={() => run.mutate(s.id)}>
                {tr('Jalankan')}
              </Button>
            </li>
          )
        })}
      </ul>
      <footer className="border-t border-line p-3">
        <Button
          variant="destructive"
          className="w-full"
          disabled={reset.isPending}
          onClick={() => reset.mutate()}
        >
          <RotateCcw /> {tr('Reset ke kondisi awal')}
        </Button>
      </footer>
    </aside>
  )
}

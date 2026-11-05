'use client'

import type { UiEvent, UnitLive } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import { useCallback, useEffect, useState } from 'react'
import { ErrorState, Skeleton } from '@/components/states/states'
import { ApiError, api } from '@/lib/api'
import { localizeData } from '@/lib/i18n'
import { useLive, useUnits } from '@/lib/live/store'
import { useSiteMeta } from '@/lib/queries'
import { play } from '@/lib/sound'
import { LoginScreen, P2hScreen, PairScreen } from './setup-screens'
import { useTablet } from './store'
import { TabletMain } from './tablet-main'
import type { TabletMessage, TabletState } from './types'

const UNIT_KEY = 'fms.tablet.unit'
const THEME_KEY = 'fms.tablet.theme'

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeLocal(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(key)
    else localStorage.setItem(key, v)
  } catch {
    // penyimpanan perangkat tidak tersedia: pilihan hanya berlaku sampai halaman ditutup
  }
}

type Stage = 'loading' | 'pair' | 'login' | 'p2h' | 'main'

/** Aplikasi tablet operator: pairing unit, login, P2H, lalu layar navigasi. */
export function TabletApp() {
  const [unitId, setUnitId] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>('loading')
  const [themeOverride, setThemeOverride] = useState<'light' | 'dark' | null>(null)
  const meta = useSiteMeta()

  useEffect(() => {
    const u = readLocal(UNIT_KEY)
    setUnitId(u)
    setThemeOverride((readLocal(THEME_KEY) as 'light' | 'dark' | null) ?? null)
    setStage(u ? 'loading' : 'pair')
  }, [])

  const state = useQuery({
    queryKey: ['tablet-state', unitId],
    queryFn: () => api<TabletState>('/api/tablet/state'),
    enabled: !!unitId && (stage === 'loading' || stage === 'p2h' || stage === 'main'),
    retry: false,
  })
  const geofences = useQuery({
    queryKey: ['tablet-geofences'],
    queryFn: () => api<FeatureCollection>('/api/tablet/geofences'),
    enabled: stage === 'main',
    staleTime: 60_000,
  })

  // status awal dari state
  useEffect(() => {
    if (stage !== 'loading' || !unitId) return
    if (state.isSuccess) {
      if (state.data.unit?.id !== unitId) {
        // sesi milik unit lain: minta login ulang
        void api('/api/tablet/logout', { method: 'POST' }).finally(() => setStage('login'))
        return
      }
      // sesi masih jalan tapi P2H belum diisi (mis. halaman dimuat ulang di layar P2H)
      setStage(state.data.p2h.done ? 'main' : 'p2h')
    } else if (state.isError)
      setStage(state.error instanceof ApiError && state.error.status === 401 ? 'login' : 'main')
  }, [stage, unitId, state.isSuccess, state.isError, state.data, state.error])

  // isi store dari state
  useEffect(() => {
    if (!state.data) return
    useTablet.setState({
      messages: state.data.messages,
      broadcasts: state.data.broadcasts,
      breakdown: state.data.breakdown,
      orders: state.data.orders,
      rit: state.data.live?.rit ?? useTablet.getState().rit,
    })
  }, [state.data])
  useEffect(() => {
    if (!geofences.data) return
    const zones: Record<string, { name: string; type: string; limit: number | null }> = {}
    for (const f of geofences.data.features) {
      const p = f.properties as { id: string; name: string; type: string; speedLimitKmh: number | null }
      zones[p.id] = { name: p.name, type: p.type, limit: p.speedLimitKmh }
    }
    useTablet.setState({ zones })
  }, [geofences.data])

  // tema siang/malam dari shift, bisa dipaksa manual
  const theme = themeOverride ?? state.data?.shift.theme ?? 'light'
  useEffect(() => {
    const el = document.documentElement
    el.dataset.theme = theme
    el.dataset.surface = 'tablet'
    return () => {
      el.dataset.theme = 'dark'
      delete el.dataset.surface
    }
  }, [theme])

  // SSE tablet
  const refetch = state.refetch
  useEffect(() => {
    if (stage !== 'main' || !unitId) return
    let es: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    const syncMe = () => {
      const u = useUnits.getState().units[unitId]
      if (u) useTablet.setState({ me: u })
    }
    const handle = (ev: UiEvent | { type: 'snapshot'; data: { units: UnitLive[] } }) => {
      switch (ev.type) {
        case 'snapshot':
          useUnits.getState().applySnapshot(ev.data.units)
          syncMe()
          return
        case 'units':
          useUnits.getState().applyLite(ev.data)
          syncMe()
          return
        case 'clock':
          useLive.getState().setClock(ev.data)
          return
        case 'message': {
          const d = ev.data as unknown as TabletMessage & {
            kind?: string
            ids?: number[]
            readAt?: string
            conversationId: string
          }
          if (d.kind === 'read') {
            useTablet.setState((s) => ({
              messages: s.messages.map((m) =>
                d.ids?.includes(m.id) ? { ...m, readAt: d.readAt ?? m.readAt } : m,
              ),
            }))
            return
          }
          if (d.conversationId.startsWith('broadcast:')) {
            useTablet.setState((s) => ({ broadcasts: [...s.broadcasts.filter((b) => b.id !== d.id), d] }))
            play('order')
          } else {
            useTablet.setState((s) => ({
              messages: s.messages.some((m) => m.id === d.id) ? s.messages : [...s.messages, d],
            }))
            if (d.senderKind === 'dispatcher') play('message')
          }
          return
        }
        case 'breakdown_updated':
          void refetch()
          return
        case 'order': {
          const o = ev.data as unknown as import('@/lib/orders').OrderLite
          if (o.unitId !== unitId || o.status !== 'sent') return
          useTablet.setState((s) => ({ orders: [...s.orders.filter((x) => x.id !== o.id), o] }))
          play('order')
          return
        }
        case 'order_updated': {
          const o = ev.data as { id?: number; status?: string }
          if (o.id && o.status !== 'sent')
            useTablet.setState((s) => ({ orders: s.orders.filter((x) => x.id !== o.id) }))
          // diterima: ambil ulang rute fleet / rute perintah (follow_route langsung completed saat diterima)
          if (o.status === 'acknowledged' || o.status === 'in_progress' || o.status === 'completed')
            void refetch()
          return
        }
        case 'cycle': {
          const d = ev.data as { unitId: string; rit: number; status: string }
          if (d.unitId === unitId && d.status === 'valid') useTablet.setState({ rit: d.rit })
          return
        }
        case 'zone':
          if (ev.data.kind === 'enter' && ev.data.unitId === unitId) {
            const z = useTablet.getState().zones[ev.data.geofenceId]
            if (
              z &&
              (z.type === 'restricted' ||
                z.type === 'loading' ||
                z.type === 'dumping' ||
                z.type === 'speed_zone')
            ) {
              useTablet.setState({ zone: { id: ev.data.geofenceId, ts: Date.now() } })
              if (z.type === 'restricted') play('warning')
            }
          }
          return
        default:
          return
      }
    }
    let retry = 0
    const connect = () => {
      if (stopped) return
      es = new EventSource('/api/tablet/stream')
      es.onopen = () => {
        retry = 0
        useTablet.setState({ connected: true })
      }
      es.onmessage = (m) => {
        try {
          handle(localizeData(JSON.parse(m.data)))
        } catch {
          // lewati pesan rusak
        }
      }
      es.onerror = async () => {
        useTablet.setState({ connected: false })
        if (es?.readyState === EventSource.CLOSED) {
          es.close()
          const res = await fetch('/api/tablet/state').catch(() => null)
          if (res?.status === 401) {
            setStage('login')
            return
          }
          retry++
          timer = setTimeout(connect, Math.min(15_000, 1000 * 2 ** Math.min(retry, 4)))
        }
      }
    }
    connect()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      es?.close()
    }
  }, [stage, unitId, refetch])

  const logout = useCallback(async () => {
    await api('/api/tablet/logout', { method: 'POST' }).catch(() => null)
    useTablet.setState({ overlay: null, me: null })
    setStage('login')
  }, [])

  if (stage === 'pair' || !unitId) {
    return (
      <PairScreen
        onPair={(id) => {
          writeLocal(UNIT_KEY, id)
          setUnitId(id)
          setStage('login')
        }}
      />
    )
  }
  if (stage === 'login') {
    return (
      <LoginScreen
        unitId={unitId}
        onLogin={() => setStage('p2h')}
        onUnpair={() => {
          writeLocal(UNIT_KEY, null)
          setUnitId(null)
          setStage('pair')
        }}
      />
    )
  }
  if (stage === 'p2h') {
    return (
      <P2hScreen
        unitId={unitId}
        lastHm={state.data?.p2h.lastHm ?? null}
        onDone={async ({ breakdown }) => {
          // ambil state terbaru dulu: kalau overlay dibuka sebelum breakdown baru masuk store,
          // lembar breakdown menampilkan form Lapor breakdown (dikira belum ada breakdown)
          const r = await state.refetch()
          useTablet.setState({
            breakdown: r.data?.breakdown ?? useTablet.getState().breakdown,
            // P2H tidak lolos: langsung tampilkan status breakdown (unit tidak bisa ganti status sampai selesai)
            overlay: breakdown ? 'breakdown' : null,
          })
          setStage('main')
        }}
      />
    )
  }
  if (stage === 'loading' || !state.data || !meta.data) {
    if (state.isError && !(state.error instanceof ApiError && state.error.status === 401)) {
      return (
        <div className="p-8">
          <ErrorState message={state.error.message} onRetry={() => void state.refetch()} />
        </div>
      )
    }
    return <Skeleton className="h-dvh rounded-none" />
  }
  return (
    <TabletMain
      state={state.data}
      meta={meta.data}
      geofences={geofences.data ?? null}
      theme={theme}
      onToggleTheme={() => {
        const next = theme === 'dark' ? 'light' : 'dark'
        writeLocal(THEME_KEY, next)
        setThemeOverride(next)
      }}
      onLogout={() => void logout()}
      refresh={() => void state.refetch()}
    />
  )
}

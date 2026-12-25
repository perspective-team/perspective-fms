'use client'

import { fmtTimeSec } from '@fms/domain'
import type { TabletAssignment, UiEvent, UnitLive } from '@fms/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ErrorState, Skeleton } from '@/components/states/states'
import { ApiError, api } from '@/lib/api'
import { localizeData, tr } from '@/lib/i18n'
import { siteNow, useLive, useUnits } from '@/lib/live/store'
import { ORDER_STATUS_LABEL, type OrderLite, orderText } from '@/lib/orders'
import type { SignCollection } from '@/lib/queries'
import { useSiteMeta } from '@/lib/queries'
import { siteKey, sitePath } from '@/lib/site-path'
import { play } from '@/lib/sound'
import { storedTheme } from '@/lib/theme'
import { assignmentKey, assignmentToast } from './assignment-view'
import { FitCheckScreen } from './fit-check-screen'
import { afterTrip, type TripEvent } from './ritase'
import { LoginScreen, P2hScreen, PairScreen } from './setup-screens'
import { ShiftEndDone, type ShiftEndResult } from './shift-end'
import { useTablet } from './store'
import { BD_STEPS, TabletMain } from './tablet-main'
import { useTabletToasts } from './toasts'
import type { TabletMessage, TabletState } from './types'

// per site: kunci lama tanpa site diabaikan, unitnya bisa milik site lain
const UNIT_KEY = 'fms.tablet.unit'
const THEME_KEY = 'fms.tablet.theme'

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(siteKey(key))
  } catch {
    return null
  }
}
function writeLocal(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(siteKey(key))
    else localStorage.setItem(siteKey(key), v)
  } catch {
    // penyimpanan perangkat tidak tersedia: pilihan hanya berlaku sampai halaman ditutup
  }
}

type Stage = 'loading' | 'pair' | 'login' | 'p2h' | 'fit' | 'main' | 'done'

const ZONE_TITLE: Record<string, (name: string) => string> = {
  restricted: (n) => tr('Area terlarang: {0}', n),
  loading: (n) => tr('Area front: {0}', n),
  dumping: (n) => tr('Processor: {0}', n),
  speed_zone: (n) => tr('Zona batas speed: {0}', n),
}
const ZONE_TYPE: Record<string, () => string> = {
  restricted: () => tr('Area terlarang'),
  loading: () => tr('Area front'),
  dumping: () => tr('Processor'),
  speed_zone: () => tr('Zona batas speed'),
}

/** Aplikasi tablet operator: pairing unit, login, P2H, lalu layar navigasi. */
export function TabletApp() {
  const [unitId, setUnitId] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>('loading')
  /** pilihan tema manual, disimpan "tanggal|shift|tema": cuma berlaku di shift tempat dipilih */
  const [themeOverride, setThemeOverride] = useState<string | null>(null)
  const [done, setDone] = useState<NonNullable<ShiftEndResult> | null>(null)
  // file peta butuh sesi tablet
  const meta = useSiteMeta(stage === 'p2h' || stage === 'fit' || stage === 'main')
  // status terakhir tiap perintah yang pernah dilihat, untuk membedakan "diterima" dari "selesai"
  const orderCache = useRef(new Map<number, OrderLite>())

  useEffect(() => {
    const u = readLocal(UNIT_KEY)
    setUnitId(u)
    setThemeOverride(readLocal(THEME_KEY))
    setStage(u ? 'loading' : 'pair')
  }, [])

  const state = useQuery({
    queryKey: ['tablet-state', unitId],
    queryFn: () => api<TabletState>('/api/tablet/state'),
    enabled: !!unitId && (stage === 'loading' || stage === 'p2h' || stage === 'fit' || stage === 'main'),
    retry: false,
  })
  const geofences = useQuery({
    queryKey: ['tablet-geofences'],
    queryFn: () => api<FeatureCollection>('/api/tablet/geofences'),
    enabled: stage === 'main',
    staleTime: 60_000,
    // gagal (sinyal putus saat masuk layar utama): coba lagi tiap 30 detik, tanpa ini zona/batas speed kosong seharian
    refetchInterval: (q) => (q.state.status === 'error' ? 30_000 : false),
  })
  const roads = useQuery({
    queryKey: ['tablet-roads'],
    queryFn: () => api<{ segments: FeatureCollection; signs: SignCollection }>('/api/tablet/roads'),
    enabled: stage === 'main',
    staleTime: 60_000,
    // gagal (sinyal putus saat masuk layar utama): coba lagi tiap 30 detik, tanpa ini zona/batas speed kosong seharian
    refetchInterval: (q) => (q.state.status === 'error' ? 30_000 : false),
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
      // sesi masih jalan tapi P2H / bugar selamat belum diisi (mis. halaman dimuat ulang di layar itu).
      // P2H tidak lolos (unit breakdown) tidak lewat form bugar selamat.
      setStage(
        !state.data.p2h.done ? 'p2h' : state.data.fitCheck.done || state.data.breakdown ? 'main' : 'fit',
      )
    } else if (state.isError)
      setStage(state.error instanceof ApiError && state.error.status === 401 ? 'login' : 'main')
  }, [stage, unitId, state.isSuccess, state.isError, state.data, state.error])

  // data terbaru untuk handler SSE (efek SSE tidak dimuat ulang tiap state berubah)
  const stateRef = useRef<TabletState | undefined>(undefined)
  stateRef.current = state.data

  // penugasan terakhir yang dilihat: berubah (pindah fleet, fleet alat muat diaktifkan) = toast Penugasan baru
  const lastAssignment = useRef<TabletAssignment | undefined>(undefined)
  useEffect(() => {
    // sesi baru (login lagi, unit lain): penugasan pertama sesi itu bukan "penugasan baru"
    if (stage === 'login' || stage === 'pair') lastAssignment.current = undefined
  }, [stage])

  // isi store dari state
  useEffect(() => {
    if (!state.data) return
    const next = state.data.assignment
    const title = assignmentToast(lastAssignment.current, next)
    lastAssignment.current = next
    if (title) {
      const loader = next.loader?.unitId ?? null
      useTabletToasts.getState().push({
        id: `assignment-${assignmentKey(next)}`,
        kind: 'assignment',
        title,
        at: Date.now(),
        detail: {
          ...(next.fleetName ? { fleet: next.fleetName } : {}),
          ...(next.task ? { task: next.task } : {}),
          ...(loader ? { loader } : {}),
          ...(next.load ? { load: next.load.name } : {}),
          ...(next.dump ? { dump: next.dump.name } : {}),
          ...(next.material ? { material: `${next.material.name} (${next.material.unit})` } : {}),
        },
      })
      play('message')
    }
    for (const o of state.data.orders) if (!orderCache.current.has(o.id)) orderCache.current.set(o.id, o)
    useTablet.setState({
      messages: state.data.messages,
      broadcasts: state.data.broadcasts,
      breakdown: state.data.breakdown,
      orders: state.data.orders,
      rit: state.data.ritaseToday,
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

  // tema siang/malam dari shift; pilihan manual berlaku sampai shift berganti (nilai lama tanpa shift diabaikan)
  const shiftKey = state.data ? `${state.data.shift.date}|${state.data.shift.code}|` : null
  const manual = shiftKey && themeOverride?.startsWith(shiftKey) ? themeOverride.slice(shiftKey.length) : null
  const theme = manual === 'light' || manual === 'dark' ? manual : (state.data?.shift.theme ?? 'light')
  useEffect(() => {
    const el = document.documentElement
    el.dataset.theme = theme
    el.dataset.surface = 'tablet'
    return () => {
      el.dataset.theme = storedTheme()
      delete el.dataset.surface
    }
  }, [theme])

  // SSE tablet
  const refetch = state.refetch
  const refetchRoads = roads.refetch
  const qc = useQueryClient()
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
            if (d.senderKind === 'dispatcher') {
              play('message')
              const t = useTablet.getState()
              // modal pesan di tengah (Tutup / Buka Chat), tidak tertutup sendiri; lembar Chat terbuka = sudah terbaca di sana
              const toast = {
                id: `chat-${d.id}`,
                kind: 'chat' as const,
                title: tr('Pesan dari {0}', d.senderName ?? 'Control room'),
                body: d.body,
                at: Date.now(),
                detail: { sender: d.senderName ?? 'Control room', time: fmtTimeSec(d.createdAt) },
              }
              if (t.overlay !== 'chat') useTabletToasts.getState().push(toast)
            }
          }
          return
        }
        case 'breakdown_updated': {
          void refetch()
          const d = ev.data as { id?: number; unitId?: string; status?: string }
          // 'reported' = laporan operator sendiri (sudah ada konfirmasi kirim), bukan kabar baru
          if (d.unitId !== unitId || !d.status || d.status === 'reported') return
          if (d.status === 'resolved') {
            // perbaikan selesai: langsung logout (hapus cookie sesi) ke layar login, operator login + P2H dari awal
            useTablet.setState({ overlay: null, me: null, breakdown: null })
            play('message')
            void api('/api/tablet/logout', { method: 'POST' }).finally(() => {
              setStage('login')
              toast.success(tr('Perbaikan {0} selesai. Silakan login lagi.', unitId), {
                position: 'top-center',
              })
            })
            return
          }
          const idx = BD_STEPS.findIndex((s) => s.key === d.status)
          const step = BD_STEPS[idx]
          if (!step) return
          const category = useTablet.getState().breakdown?.categoryName
          // tiap tahap baru dari control room berbunyi: operator sering tidak melihat layar saat menunggu
          play('order')
          useTabletToasts.getState().push({
            id: `breakdown-${d.id ?? 0}-${d.status}`,
            kind: 'breakdown',
            title: tr('Breakdown: {0}', step.label),
            at: Date.now(),
            detail: {
              stageKey: d.status,
              stage: step.label,
              progress: `${idx + 1} / ${BD_STEPS.length}`,
              ...(category ? { category } : {}),
            },
          })
          return
        }
        case 'site_changed': {
          // fleet alat muat ini diubah di Setting fleet: ambil ulang kartu penugasan dan rute
          if ((ev.data as { kind?: string }).kind === 'fleets') void refetch()
          // jalan digambar/dinonaktifkan di Site Editor: peta tablet ambil ulang ruas
          if ((ev.data as { kind?: string }).kind === 'road') void refetchRoads()
          // peta dasar diaktifkan atau overlay desain pit diubah: peta tablet ganti source tanpa dibuat ulang
          const k = (ev.data as { kind?: string }).kind
          if (k === 'basemap' || k === 'overlay') void qc.invalidateQueries({ queryKey: ['tablet-site-map'] })
          return
        }
        case 'order': {
          const o = ev.data as unknown as OrderLite
          if (o.unitId !== unitId || o.status !== 'sent') return
          orderCache.current.set(o.id, o)
          // server cuma punya satu perintah 'sent' per unit: perintah baru menggantikan yang lama
          useTablet.setState({ orders: [o] })
          play('order')
          // state yang sedang dimuat (mis. sesudah Terima) bisa lebih tua dari perintah ini dan menimpanya:
          // ambil ulang, TanStack membatalkan request lama jadi respons terbaru yang menang
          void refetch()
          return
        }
        case 'order_updated': {
          const kind = (ev.data as { kind?: string }).kind
          // penugasan berubah/diterima atau fleet (alat muat) diaktifkan: ambil ulang kartu Arahan penugasan
          if (kind === 'assignment' || kind === 'fleet') {
            void refetch()
            return
          }
          const o = ev.data as Partial<OrderLite>
          if (o.id && o.status !== 'sent')
            useTablet.setState((s) => ({ orders: s.orders.filter((x) => x.id !== o.id) }))
          // diterima/tiba/dibatalkan: ambil ulang rute fleet / rute perintah (follow_route dan go_to selesai saat
          // unit tiba) dan baris Assign yang menunggu
          if (
            o.status === 'acknowledged' ||
            o.status === 'in_progress' ||
            o.status === 'completed' ||
            o.status === 'cancelled'
          )
            void refetch()
          if (o.id && o.status && (o.unitId ?? unitId) === unitId) {
            const prev = orderCache.current.get(o.id)
            const merged = { ...prev, ...o } as OrderLite
            orderCache.current.set(o.id, merged)
            const loaders = stateRef.current?.loaders ?? {}
            const summary = orderText(merged, (f) => loaders[f] ?? f)
            const note: Record<string, string> = merged.note ? { note: merged.note } : {}
            // standby/lanjut langsung "completed" saat Terima: tetap kabar "diterima"
            const justAcked =
              o.status === 'acknowledged' ||
              (prev?.status === 'sent' && (o.status === 'in_progress' || o.status === 'completed'))
            if (justAcked) {
              useTabletToasts.getState().push({
                id: `order-${o.id}-acked`,
                kind: 'order_acked',
                title: tr('Perintah diterima'),
                body: summary,
                at: Date.now(),
                detail: { ...note },
              })
            } else if (o.status === 'completed' || o.status === 'cancelled') {
              useTabletToasts.getState().push({
                id: `order-${o.id}-${o.status}`,
                kind: 'order_status',
                title: o.status === 'completed' ? tr('Perintah selesai') : tr('Perintah dibatalkan'),
                body: summary,
                at: Date.now(),
                detail: { status: ORDER_STATUS_LABEL[o.status] ?? o.status, ...note },
              })
            }
          }
          return
        }
        case 'cycle': {
          const r = afterTrip(useTablet.getState().rit, ev.data as TripEvent, {
            unitId,
            operatorId: stateRef.current?.operator?.id,
          })
          if (!r) return
          useTablet.setState({ rit: r.rit })
          if (!r.mine) return
          const target = stateRef.current?.fleet?.calibration.ritase_per_truck_per_shift
          useTabletToasts.getState().push({
            id: `cycle-${r.rit.shiftDate}-${r.rit.operatorDay}`,
            kind: 'cycle',
            title: tr('Ritase ke-{0} tercatat', r.rit.operatorDay),
            // target dihitung per shift, jadi tidak pernah disandingkan dengan angka sehari
            body: target ? tr('Shift ini {0} / {1}', r.rit.operatorShift, Math.round(target)) : undefined,
            at: Date.now(),
            detail: { rit: r.rit.operatorDay },
          })
          return
        }
        case 'zone':
          if (
            ev.data.kind === 'exit' &&
            ev.data.unitId === unitId &&
            useTablet.getState().restricted?.id === ev.data.geofenceId
          )
            useTablet.setState({ restricted: null })
          if (ev.data.kind === 'enter' && ev.data.unitId === unitId) {
            const z = useTablet.getState().zones[ev.data.geofenceId]
            const title = z ? ZONE_TITLE[z.type] : undefined
            if (z && title) {
              useTabletToasts.getState().push({
                id: `zone-${ev.data.geofenceId}-${ev.data.ts}`,
                kind: 'zone',
                title: title(z.name),
                body: z.limit ? tr('Batas {0} km/jam', z.limit) : undefined,
                at: Date.now(),
                detail: {
                  zone: z.name,
                  zoneType: ZONE_TYPE[z.type]?.() ?? z.type,
                  ...(z.limit ? { limit: `${z.limit} ${tr('km/jam')}` } : {}),
                  ...(z.type === 'restricted' ? { restricted: 1 } : {}),
                },
              })
              if (z.type === 'restricted') {
                play('warning')
                useTablet.setState({ restricted: { id: ev.data.geofenceId, name: z.name } })
              }
            }
          }
          return
        default:
          return
      }
    }
    let retry = 0
    let opened = false
    const connect = () => {
      if (stopped) return
      es = new EventSource(sitePath('/api/tablet/stream'))
      es.onopen = () => {
        retry = 0
        useTablet.setState({ connected: true })
        // sambung ulang: server tidak memutar ulang pesan/perintah/breakdown selama putus
        if (opened) {
          void refetch()
          void refetchRoads()
          void qc.invalidateQueries({ queryKey: ['tablet-site-map'] })
        }
        opened = true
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
          // satu request: cek sesi sekaligus segarkan state (dulu body dibuang)
          const r = await refetch()
          if (stopped) return
          // sesi ditutup: efek `expired` di bawah yang pindah ke login
          if (r.error instanceof ApiError && r.error.status === 401) return
          retry++
          // jitter plus minus 50%: tablet tidak menyambung serentak setelah server restart (#39)
          timer = setTimeout(
            connect,
            Math.min(15_000, 1000 * 2 ** Math.min(retry, 4)) * (0.5 + Math.random()),
          )
        }
      }
    }
    connect()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      es?.close()
      useTabletToasts.getState().clear()
    }
  }, [stage, unitId, refetch, refetchRoads, qc])

  // ganti shift tanpa login ulang: ambil ulang state supaya ritase, tema, dan nama shift ikut pindah
  useEffect(() => {
    if (stage !== 'main') return
    const t = setInterval(() => {
      const { connected, rit } = useTablet.getState()
      // tunggu jam site dari server: sebelum itu `siteNow()` masih jam perangkat
      if (!connected || !rit || !useLive.getState().clock) return
      if (siteNow().getTime() >= Date.parse(rit.resetAt)) void refetch()
    }, 5000)
    return () => clearInterval(t)
  }, [stage, refetch])

  // Shift selesai: sesi sudah ditutup server (cookie dihapus), tampilkan ringkasan final lalu ke login
  const shiftDone = useCallback((r: ShiftEndResult) => {
    useTablet.setState({ overlay: null, me: null })
    if (r) {
      setDone(r)
      setStage('done')
    } else {
      // ketuk dua kali / sesi sudah ditutup di tempat lain: bukan error, cukup kabari lalu ke login
      // di atas: pojok kanan bawah menutupi papan PIN layar login
      toast.info(tr('Sesi sudah ditutup.'), { position: 'top-center' })
      setStage('login')
    }
  }, [])
  const sessionEnded = useCallback(() => shiftDone(null), [shiftDone])
  // sesi ditutup dari luar saat bekerja (operator diganti control room, login di tablet lain): langsung ke login,
  // tidak menunggu stream diputus server (dicek tiap menit)
  const expired = state.error instanceof ApiError && state.error.status === 401
  // P2H dan bugar selamat menangani sesi tertutup sendiri, kecuali state-nya belum pernah termuat (sinyal jelek)
  const noForm = (stage === 'p2h' || stage === 'fit') && !state.data
  useEffect(() => {
    if (!expired || (stage !== 'main' && !noForm)) return
    // jeda: Shift selesai dan perbaikan selesai juga menutup sesi, layar mereka sendiri didahulukan
    const t = setTimeout(sessionEnded, 1500)
    return () => clearTimeout(t)
  }, [stage, noForm, expired, sessionEnded])
  // data sesi operator sebelumnya masih di cache (P2H-nya sudah selesai, formulirnya kosong): ambil punya sesi baru
  // dulu, layar P2H memegang formulir dari render pertama. Gagal = cache dikosongkan, layar P2H menawarkan coba lagi
  const login = useCallback(async () => {
    const r = await refetch()
    if (r.isError) await qc.resetQueries({ queryKey: ['tablet-state'] })
    setStage('p2h')
  }, [refetch, qc])
  // Keluar dari unit sebelum Mulai kerja: sesi sudah ditutup server, kembali ke pilih nama
  const leftUnit = useCallback(() => {
    useTablet.setState({ overlay: null, me: null, breakdown: null })
    setStage('login')
  }, [])

  if (stage === 'done' && done) {
    return (
      <ShiftEndDone
        summary={done.summary}
        info={done.info}
        onContinue={() => {
          setDone(null)
          setStage('login')
        }}
      />
    )
  }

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
        onLogin={login}
        onUnpair={() => {
          writeLocal(UNIT_KEY, null)
          setUnitId(null)
          setStage('pair')
        }}
      />
    )
  }
  // formulir P2H ikut kelas unit (dari state server): tanpa state, layar memuat atau gagal di bawah yang tampil
  if (stage === 'p2h' && state.data) {
    return (
      <P2hScreen
        unitId={unitId}
        template={state.data.p2h.template}
        lastHm={state.data.p2h.lastHm}
        prevHm={state.data.p2h.prevHm}
        liveHm={state.data.live?.hm ?? null}
        onDone={async ({ breakdown }) => {
          // ambil state terbaru dulu: kalau overlay dibuka sebelum breakdown baru masuk store,
          // lembar breakdown menampilkan form Lapor breakdown (dikira belum ada breakdown)
          const r = await state.refetch()
          useTablet.setState({
            breakdown: r.data?.breakdown ?? useTablet.getState().breakdown,
            // P2H tidak lolos: langsung tampilkan status breakdown (unit tidak bisa ganti status sampai selesai)
            overlay: breakdown ? 'breakdown' : null,
          })
          // P2H lolos: form bugar selamat dulu, baru kartu Arahan penugasan
          setStage(breakdown ? 'main' : 'fit')
        }}
        onLeave={leftUnit}
        onSessionEnded={sessionEnded}
      />
    )
  }
  if (stage === 'fit' && state.data) {
    return (
      <FitCheckScreen
        name={state.data.operator?.name ?? ''}
        onDone={async () => {
          await state.refetch()
          setStage('main')
        }}
        onLeave={leftUnit}
        onSessionEnded={sessionEnded}
      />
    )
  }
  if (stage === 'loading' || !state.data || !meta.data) {
    const stateFailed = state.isError && !(state.error instanceof ApiError && state.error.status === 401)
    if (stateFailed || meta.isError) {
      return (
        <div className="p-8">
          <ErrorState
            message={(stateFailed ? state.error : meta.error)?.message ?? ''}
            onRetry={() => {
              void state.refetch()
              void meta.refetch()
            }}
          />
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
      roads={roads.data?.segments ?? null}
      signs={roads.data?.signs ?? null}
      theme={theme}
      onToggleTheme={() => {
        const next = `${shiftKey ?? ''}${theme === 'dark' ? 'light' : 'dark'}`
        writeLocal(THEME_KEY, next)
        setThemeOverride(next)
      }}
      refresh={() => void state.refetch()}
      onShiftDone={shiftDone}
      onLeave={leftUnit}
    />
  )
}

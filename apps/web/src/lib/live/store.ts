'use client'

import type { AlertLite, ClockEvent, KpiShift, UnitLite, UnitLive, WeatherCondition } from '@fms/shared'
import { create } from 'zustand'

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline'

export type FeedItem = {
  id: string
  ts: string
  kind: 'cycle' | 'zone' | 'alert' | 'message' | 'status'
  unitId: string | null
  title: string
  detail?: string | null
  severity?: AlertLite['severity']
}

type LiveState = {
  connection: ConnectionState
  clock: ClockEvent | null
  /** jam browser (ms) saat event clock terakhir diterima */
  clockReceivedAt: number
  weather: WeatherCondition
  openAlerts: number
  muted: boolean
  kpi: KpiShift | null
  feed: FeedItem[]
  alerts: AlertLite[]
  selectedUnitId: string | null
  followUnit: boolean
  setConnection: (c: ConnectionState) => void
  setClock: (c: ClockEvent) => void
  setWeather: (w: WeatherCondition) => void
  setOpenAlerts: (n: number) => void
  setMuted: (m: boolean) => void
  setKpi: (k: KpiShift) => void
  pushFeed: (f: FeedItem) => void
  upsertAlert: (a: AlertLite) => void
  select: (id: string | null, follow?: boolean) => void
  setFollow: (f: boolean) => void
}

const FEED_MAX = 80

export const useLive = create<LiveState>((set) => ({
  connection: 'connecting',
  clock: null,
  clockReceivedAt: 0,
  weather: 'cerah',
  openAlerts: 0,
  muted: false,
  kpi: null,
  feed: [],
  alerts: [],
  selectedUnitId: null,
  followUnit: false,
  setConnection: (connection) => set({ connection }),
  setClock: (clock) =>
    set((s) => ({ clock, clockReceivedAt: Date.now(), weather: clock.weather ?? s.weather })),
  setWeather: (weather) => set({ weather }),
  setOpenAlerts: (openAlerts) => set({ openAlerts }),
  setMuted: (muted) => set({ muted }),
  setKpi: (kpi) => set({ kpi, openAlerts: kpi.openAlerts }),
  pushFeed: (f) => set((s) => ({ feed: [f, ...s.feed.filter((x) => x.id !== f.id)].slice(0, FEED_MAX) })),
  upsertAlert: (a) =>
    set((s) => {
      const rest = s.alerts.filter((x) => x.id !== a.id)
      return { alerts: [a, ...rest].slice(0, 200) }
    }),
  select: (selectedUnitId, follow = false) => set({ selectedUnitId, followUnit: follow }),
  setFollow: (followUnit) => set({ followUnit }),
}))

/** Waktu site sekarang: jam simulasi (diekstrapolasi sesuai kecepatan sim) atau jam browser. */
export function siteNow(): Date {
  const { clock, clockReceivedAt } = useLive.getState()
  if (!clock) return new Date()
  const base = new Date(clock.simTime).getTime()
  if (clock.paused) return new Date(base)
  return new Date(base + (Date.now() - clockReceivedAt) * clock.speed)
}

// ------------------------------------------------------------- posisi unit

export type UnitState = UnitLive | (UnitLite & Partial<UnitLive>)

type Track = {
  /** posisi tampil sebelumnya (awal interpolasi) */
  fromLon: number
  fromLat: number
  fromHdg: number
  toLon: number
  toLat: number
  toHdg: number
  /** waktu browser mulai & durasi interpolasi (ms) */
  t0: number
  dur: number
}

type UnitsState = {
  units: Record<string, UnitState>
  /** naik tiap ada data baru (untuk komponen daftar, dibatasi 1x/detik oleh server) */
  version: number
  applySnapshot: (list: UnitLive[]) => void
  applyLite: (list: UnitLite[]) => void
}

/** Jejak interpolasi di luar React (dibaca peta tiap frame). */
export const tracks = new Map<string, Track>()

function lerpAngle(a: number, b: number, t: number) {
  const d = ((b - a + 540) % 360) - 180
  return (a + d * t + 360) % 360
}

/** Posisi tampil sekarang untuk unit (interpolasi halus antar update 1 detik). */
export function displayPos(
  id: string,
  now = performance.now(),
): { lon: number; lat: number; hdg: number } | null {
  const t = tracks.get(id)
  if (!t) return null
  const k = Math.min(1, Math.max(0, (now - t.t0) / t.dur))
  return {
    lon: t.fromLon + (t.toLon - t.fromLon) * k,
    lat: t.fromLat + (t.toLat - t.fromLat) * k,
    hdg: lerpAngle(t.fromHdg, t.toHdg, k),
  }
}

function updateTrack(u: UnitLite) {
  const now = performance.now()
  const cur = displayPos(u.id, now)
  const jump = cur ? Math.abs(cur.lon - u.lon) + Math.abs(cur.lat - u.lat) > 0.003 : true
  tracks.set(u.id, {
    fromLon: cur && !jump ? cur.lon : u.lon,
    fromLat: cur && !jump ? cur.lat : u.lat,
    fromHdg: cur && !jump ? cur.hdg : u.hdg,
    toLon: u.lon,
    toLat: u.lat,
    // unit diam: pertahankan heading supaya ikon tidak berputar karena noise GPS
    toHdg: u.spd < 2 && cur ? cur.hdg : u.hdg,
    t0: now,
    dur: 1050,
  })
}

export const useUnits = create<UnitsState>((set) => ({
  units: {},
  version: 0,
  applySnapshot: (list) => {
    tracks.clear()
    const units: Record<string, UnitState> = {}
    for (const u of list) {
      units[u.id] = u
      updateTrack(u)
    }
    set((s) => ({ units, version: s.version + 1 }))
  },
  applyLite: (list) =>
    set((s) => {
      const units = { ...s.units }
      for (const u of list) {
        units[u.id] = { ...units[u.id], ...u }
        updateTrack(u)
      }
      return { units, version: s.version + 1 }
    }),
}))

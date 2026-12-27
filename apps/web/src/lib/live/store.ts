'use client'

import type {
  AlertLite,
  ClockEvent,
  KpiShift,
  OperatorChanged,
  UnitLite,
  UnitLive,
  WeatherCondition,
} from '@fms/shared'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { nextStopStart, stopReason } from '@/lib/units'

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline'

export type FeedItem = {
  id: string
  ts: string
  kind: 'cycle' | 'zone' | 'alert' | 'message' | 'status'
  unitId: string | null
  title: string
  detail?: string | null
  severity?: AlertLite['severity']
  /** kejadian zona: geofence & arah, buat warna dan ikon toast */
  geofenceId?: string
  dir?: 'enter' | 'exit'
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

/** `loginAt`: waktu login operator dari event `operator_changed` (cuma kalau login terjadi sejak halaman dibuka). */
export type UnitState = (UnitLive | (UnitLite & Partial<UnitLive>)) & { loginAt?: string }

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
  /** operator login/logout di unit (event `operator_changed`); unit tanpa data live diabaikan */
  setOperator: (e: OperatorChanged) => void
}

/** Jejak interpolasi di luar React (dibaca peta tiap frame). */
export const tracks = new Map<string, Track>()

function lerpAngle(a: number, b: number, t: number) {
  const d = ((b - a + 540) % 360) - 180
  return (a + d * t + 360) % 360
}

/** Ada unit yang masih bergerak di layar (interpolasi belum selesai)? Peta melewati frame kalau tidak. */
export function anyTrackMoving(now = performance.now()): boolean {
  for (const t of tracks.values()) {
    if (now - t.t0 < t.dur && (t.fromLon !== t.toLon || t.fromLat !== t.toLat || t.fromHdg !== t.toHdg))
      return true
  }
  return false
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

const MIN_TRACK_MS = 1050
/** cukup untuk unit jauh di tablet (dikirim tiap 5 dtk) */
const MAX_TRACK_MS = 5500
/** jeda lebih dari ini = unit tadinya diam; mulai jalan lagi dengan durasi biasa, bukan merayap */
const PAUSE_MS = 6000
const PAUSE_TRACK_MS = 2500
/** durasi = jeda terakhir x 1,5: posisi berikut yang telat sedikit datang sebelum unit sampai, jadi tidak berhenti-jalan */
const TRACK_STRETCH = 1.5
/** unit pelan yang arahnya berbalik hampir 180 derajat sedang mundur: ikon tetap menghadap arah badan */
const REVERSE_KMH = 8
const REVERSE_DEG = 150

/** geser posisi unit diam di bawah ini dianggap noise GPS (simulator 1 m, GPS asli bisa beberapa meter) */
const STILL_M = 5

/** jarak kira-kira dalam meter, cukup untuk jarak pendek di satu site */
function distM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const kx = 111_320 * Math.cos((lat1 * Math.PI) / 180)
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 110_574)
}

function trackDuration(gap: number): number {
  if (gap > PAUSE_MS) return PAUSE_TRACK_MS
  return Math.min(MAX_TRACK_MS, Math.max(MIN_TRACK_MS, gap * TRACK_STRETCH))
}

function nextHeading(cur: { hdg: number } | null, u: UnitLite): number {
  if (!cur) return u.hdg
  // unit diam: pertahankan heading supaya ikon tidak berputar karena noise GPS
  if (u.spd < 2) return cur.hdg
  const turn = Math.abs(((u.hdg - cur.hdg + 540) % 360) - 180)
  return u.spd < REVERSE_KMH && turn > REVERSE_DEG ? cur.hdg : u.hdg
}

function updateTrack(u: UnitLite) {
  const now = performance.now()
  const prev = tracks.get(u.id)
  // posisi sama dengan tujuan sekarang: server cuma mengulang data lama, biarkan gerakan berjalan
  if (prev && prev.toLon === u.lon && prev.toLat === u.lat) return
  // unit diam: geser GPS beberapa meter diabaikan, kalau tidak peta yang ikut unit ikut bergoyang
  if (prev && u.spd < 2 && distM(prev.toLon, prev.toLat, u.lon, u.lat) < STILL_M) return
  const cur = displayPos(u.id, now)
  const jump = cur ? Math.abs(cur.lon - u.lon) + Math.abs(cur.lat - u.lat) > 0.003 : true
  tracks.set(u.id, {
    fromLon: cur && !jump ? cur.lon : u.lon,
    fromLat: cur && !jump ? cur.lat : u.lat,
    fromHdg: cur && !jump ? cur.hdg : u.hdg,
    toLon: u.lon,
    toLat: u.lat,
    toHdg: nextHeading(cur, u),
    t0: now,
    // durasi ikut jeda posisi baru (simulator kirim tiap 2 detik), jadi unit tidak jalan-berhenti
    dur: prev ? trackDuration(now - prev.t0) : MIN_TRACK_MS,
  })
}

/** Awal unit diam saat Operasi/Delay (ms jam site), di luar React seperti `tracks`. Lihat `nextStopStart`. */
export const stopStarts = new Map<string, number>()

/** `since` cuma dipakai dari snapshot: di update ringkas nilainya sudah basi (tidak ikut dikirim). */
function updateStop(u: UnitLite, since?: string) {
  const at = nextStopStart(stopStarts.get(u.id), stopReason(u), siteNow().getTime(), since)
  if (at === undefined) stopStarts.delete(u.id)
  else stopStarts.set(u.id, at)
}

export const useUnits = create<UnitsState>((set) => ({
  units: {},
  version: 0,
  applySnapshot: (list) => {
    tracks.clear()
    stopStarts.clear()
    const units: Record<string, UnitState> = {}
    for (const u of list) {
      units[u.id] = u
      updateTrack(u)
      updateStop(u, u.since)
    }
    set((s) => ({ units, version: s.version + 1 }))
  },
  applyLite: (list) =>
    set((s) => {
      // unit yang datanya sama dipakai ulang (objek sama), jadi selector per unit tidak memicu render ulang;
      // kalau tidak ada yang berubah sama sekali, state tidak diganti
      let units: Record<string, UnitState> | null = null
      for (const u of list) {
        updateTrack(u)
        updateStop(u)
        const prev = s.units[u.id]
        if (prev && sameLite(prev, u)) continue
        units ??= { ...s.units }
        // batas speed dan awal status cuma ada di snapshot: ikuti pesan ringkas, kalau tidak panel unit menampilkan nilai
        // saat halaman dibuka. Worker memulai `since` baru di pergantian status, alasan, atau aktivitas.
        const same = prev && prev.st === u.st && prev.rs === u.rs && prev.act === u.act
        units[u.id] = {
          ...prev,
          ...u,
          limit: u.lim ?? null,
          since: same || !prev ? prev?.since : siteNow().toISOString(),
        }
      }
      return units ? { units, version: s.version + 1 } : s
    }),
  setOperator: (e) =>
    set((s) => {
      const prev = s.units[e.unitId]
      if (!prev) return s
      return {
        units: {
          ...s.units,
          [e.unitId]: {
            ...prev,
            operatorId: e.operatorId,
            loggedIn: e.operatorId !== null,
            loginAt: e.operatorId ? e.at : undefined,
          },
        },
        version: s.version + 1,
      }
    }),
}))

function sameLite(prev: UnitState, u: UnitLite) {
  for (const k in u) {
    const key = k as keyof UnitLite
    if (prev[key] !== u[key]) return false
  }
  return true
}

/**
 * Satu field semua unit sebagai `{ id: nilai }`. Komponen cuma render ulang kalau nilai field itu berubah,
 * bukan tiap posisi baru (dipakai daftar Armada, papan Dispatch, form).
 */
export function useUnitsField<K extends keyof UnitState>(field: K): Record<string, UnitState[K]> {
  return useUnits(
    useShallow((s) => {
      const out: Record<string, UnitState[K]> = {}
      for (const id in s.units) {
        const u = s.units[id]
        if (u) out[id] = u[field]
      }
      return out
    }),
  )
}

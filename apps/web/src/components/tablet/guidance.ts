'use client'

import {
  alongRoute,
  fmtDistance,
  fmtNumber,
  type ManeuverCall,
  maneuverCalls,
  nextStep,
  type RouteStep,
} from '@fms/domain'
import type { LineString } from 'geojson'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { tr } from '@/lib/i18n'
import { audioUnlocked, onUnlockChange, play } from '@/lib/sound'
import { speak } from '@/lib/speech'

/** Lebih dari ini dari garis rute selama OFF_ROUTE_MS sambil jalan = "Di luar rute" (spec Site Editor bagian 9). */
const OFF_ROUTE_M = 40
const OFF_ROUTE_MS = 10_000
const MOVING_KMH = 5

function action(step: RouteStep, dest: string | null): string {
  switch (step.kind) {
    case 'left':
      return tr('belok kiri ke {0}', step.road)
    case 'right':
      return tr('belok kanan ke {0}', step.road)
    case 'straight':
      return tr('lurus ke {0}', step.road)
    case 'uturn':
      return tr('putar balik')
    case 'arrive':
      return tr('tiba di {0}', dest ?? step.road)
  }
}

/** Baris aksi di kartu arahan: "Belok kiri ke HR-02". */
export function stepAction(step: RouteStep, dest: string | null): string {
  const s = action(step, dest)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Aksi singkat tanpa nama jalan, untuk "..., lalu belok kiri" dan baris langkah berikutnya di kartu. */
function shortAction(step: RouteStep, dest: string | null): string {
  switch (step.kind) {
    case 'left':
      return tr('belok kiri')
    case 'right':
      return tr('belok kanan')
    case 'straight':
      return tr('lurus')
    case 'uturn':
      return tr('putar balik')
    case 'arrive':
      return tr('tiba di {0}', dest ?? step.road)
  }
}

/** Jarak ucapan dibulatkan 50 m ("Dalam 300 meter"), paling kecil 50. */
const spokenM = (m: number) => fmtNumber(Math.max(50, Math.round(m / 50) * 50))

function nowSpeech(step: RouteStep, dest: string | null): string {
  switch (step.kind) {
    case 'left':
      return tr('Belok kiri sekarang ke {0}', step.road)
    case 'right':
      return tr('Belok kanan sekarang ke {0}', step.road)
    case 'straight':
      return tr('Lurus terus ke {0}', step.road)
    case 'uturn':
      return tr('Putar balik sekarang')
    case 'arrive':
      return tr('Tiba di {0}', dest ?? step.road)
  }
}

/**
 * Kalimat yang diucapkan untuk satu `ManeuverCall`: "Dalam 300 meter belok kanan ke HR-02", "Belok kanan sekarang
 * ke HR-02", "Lurus terus 200 meter"; manuver rapat digabung "..., lalu belok kiri".
 */
export function callSpeech(steps: readonly RouteStep[], call: ManeuverCall, dest: string | null): string {
  const step = steps[call.index]
  if (!step) return ''
  if (call.stage === 'straight') return tr('Lurus terus {0} meter', spokenM(call.distM))
  const main =
    call.stage === 'now'
      ? nowSpeech(step, dest)
      : tr('Dalam {0} meter {1}', spokenM(call.distM), action(step, dest))
  const next = call.chain != null ? steps[call.chain] : undefined
  return next ? tr('{0}, lalu {1}', main, shortAction(next, dest)) : main
}

/** Baris di bawah aksi utama kartu: "Lalu lurus 50 m, belok kiri" (langkah sesudah langkah sekarang). */
export function nextStepLine(steps: readonly RouteStep[], index: number, dest: string | null): string | null {
  const cur = steps[index]
  const next = steps[index + 1]
  if (!cur || !next) return null
  return tr('Lalu lurus {0}, {1}', fmtDistance(next.atM - cur.atM), shortAction(next, dest))
}

let noticeShown = false

/** Ucapkan; tanpa suara di perangkat: nada rambu + pemberitahuan sekali per halaman. Bisu: diam. */
function announce(text: string) {
  if (speak(text) !== 'unavailable') return
  play('sign')
  if (noticeShown) return
  noticeShown = true
  toast.info(tr('Suara arahan tidak tersedia di perangkat ini. Arahan tampil sebagai teks dan nada.'))
}

/** `nextLine` = baris langkah berikutnya ("Lalu lurus 50 m, belok kiri"), null kalau langkah ini yang terakhir. */
export type Guidance =
  | { kind: 'step'; step: RouteStep; distM: number; nextLine: string | null }
  | { kind: 'off' }

/**
 * Kartu + suara pemandu arah. Tiap manuver diumumkan sekali per trip (300 m, 100 m, sekarang, lalu "Lurus terus"
 * sesudah belok); daftar yang sudah
 * diumumkan dikosongkan saat `routeKey` berganti (pola `useSignAlerts`). null = kartu disembunyikan.
 */
export function useGuidance({
  steps,
  route,
  routeKey,
  me,
  dest,
}: {
  steps: RouteStep[]
  route: LineString | null
  routeKey: string
  me: { lon: number; lat: number; spd: number } | null
  dest: string | null
}): Guidance | null {
  const done = useRef(new Set<string>())
  const offSince = useRef<number | null>(null)
  const [offRoute, setOffRoute] = useState(false)
  const unlocked = useSyncExternalStore(onUnlockChange, audioUnlocked, () => false)
  const key = useRef(routeKey)
  if (key.current !== routeKey) {
    key.current = routeKey
    done.current = new Set()
    offSince.current = null
  }
  const lon = me?.lon
  const lat = me?.lat
  const moving = (me?.spd ?? 0) >= MOVING_KMH
  const at = useMemo(
    () =>
      route && steps.length > 0 && lon != null && lat != null
        ? alongRoute(route.coordinates as [number, number][], lon, lat)
        : null,
    [route, steps, lon, lat],
  )

  useEffect(() => {
    if (!at) return
    if (at.offM > OFF_ROUTE_M) {
      offSince.current ??= Date.now()
      if (moving && Date.now() - offSince.current >= OFF_ROUTE_MS) setOffRoute(true)
      return
    }
    offSince.current = null
    setOffRoute(false)
    // suara masih terkunci (halaman dimuat ulang, belum ada tap): jangan tandai, diumumkan dengan jarak terbaru
    // begitu tap pertama membuka suara (`unlocked` memicu efek ini lagi)
    if (!unlocked) return
    const call = maneuverCalls(steps, at.atM, done.current)[0]
    if (call) announce(callSpeech(steps, call, dest))
  }, [at, moving, steps, dest, unlocked])

  if (!at) return null
  const off = at.offM > OFF_ROUTE_M
  // berdiri di luar garis (titik muat di dalam front, parkir): kartu disembunyikan, bukan "Di luar rute"
  if (off && !moving) return null
  if (off && offRoute) return { kind: 'off' }
  const i = nextStep(steps, at.atM)
  const step = steps[i]
  return step
    ? { kind: 'step', step, distM: Math.max(0, step.atM - at.atM), nextLine: nextStepLine(steps, i, dest) }
    : null
}

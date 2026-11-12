'use client'

import { alongRoute, type CallStage, fmtNumber, maneuverCalls, nextStep, type RouteStep } from '@fms/domain'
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

/** Kalimat yang diucapkan: "300 meter lagi belok kiri ke HR-02", "Belok kiri sekarang". Jarak dibulatkan 10 m. */
export function stepSpeech(step: RouteStep, stage: CallStage, distM: number, dest: string | null): string {
  if (stage !== 'now')
    return tr('{0} meter lagi {1}', fmtNumber(Math.round(distM / 10) * 10), action(step, dest))
  switch (step.kind) {
    case 'left':
      return tr('Belok kiri sekarang')
    case 'right':
      return tr('Belok kanan sekarang')
    case 'straight':
      return tr('Lurus terus')
    case 'uturn':
      return tr('Putar balik sekarang')
    case 'arrive':
      return tr('Tiba di {0}', dest ?? step.road)
  }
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

export type Guidance = { kind: 'step'; step: RouteStep; distM: number } | { kind: 'off' }

/**
 * Kartu + suara pemandu arah. Tiap manuver diumumkan sekali per trip (300 m, 100 m, sekarang); daftar yang sudah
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
    const step = call ? steps[call.index] : undefined
    if (call && step) announce(stepSpeech(step, call.stage, call.distM, dest))
  }, [at, moving, steps, dest, unlocked])

  if (!at) return null
  const off = at.offM > OFF_ROUTE_M
  // berdiri di luar garis (titik muat di dalam front, parkir): kartu disembunyikan, bukan "Di luar rute"
  if (off && !moving) return null
  if (off && offRoute) return { kind: 'off' }
  const step = steps[nextStep(steps, at.atM)]
  return step ? { kind: 'step', step, distM: Math.max(0, step.atM - at.atM) } : null
}

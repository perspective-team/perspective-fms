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
  const stay = step.road === step.from
  switch (step.kind) {
    case 'left':
      return tr('belok kiri ke {0}', step.road)
    case 'right':
      return tr('belok kanan ke {0}', step.road)
    case 'straight':
      return tr('lurus ke {0}', step.road)
    case 'keep_left':
      return stay ? tr('ambil kiri, tetap di {0}', step.road) : tr('ambil kiri ke {0}', step.road)
    case 'keep_right':
      return stay ? tr('ambil kanan, tetap di {0}', step.road) : tr('ambil kanan ke {0}', step.road)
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
    case 'keep_left':
      return tr('ambil kiri')
    case 'keep_right':
      return tr('ambil kanan')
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
    case 'keep_left':
      return step.road === step.from
        ? tr('Ambil kiri sekarang, tetap di {0}', step.road)
        : tr('Ambil kiri sekarang ke {0}', step.road)
    case 'keep_right':
      return step.road === step.from
        ? tr('Ambil kanan sekarang, tetap di {0}', step.road)
        : tr('Ambil kanan sekarang ke {0}', step.road)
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

/**
 * Baris di bawah aksi utama kartu: arah langkah sesudah langkah sekarang + "Lalu lurus 50 m, belok kiri". null kalau
 * langkah sekarang yang terakhir.
 */
export function nextStepOf(
  steps: readonly RouteStep[],
  index: number,
  dest: string | null,
): { kind: RouteStep['kind']; line: string } | null {
  const cur = steps[index]
  const next = steps[index + 1]
  if (!cur || !next) return null
  return {
    kind: next.kind,
    line: tr('Lalu lurus {0}, {1}', fmtDistance(next.atM - cur.atM), shortAction(next, dest)),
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

/** Kalimat sekali saat unit keluar dari rute: "Keluar dari rute. Kembali ke HR-02". */
export function offRouteSpeech(road: string | null): string {
  return road ? tr('Keluar dari rute. Kembali ke {0}', road) : tr('Keluar dari rute. Kembali ke rute')
}

/**
 * `next` = langkah sesudah langkah sekarang (arah + baris "Lalu lurus 50 m, belok kiri"), null kalau langkah ini yang
 * terakhir. `off`: `offM` = jarak ke garis rute, `road` = jalan rute terdekat (null kalau tidak diketahui).
 */
export type Guidance =
  | {
      kind: 'step'
      step: RouteStep
      distM: number
      next: { kind: RouteStep['kind']; line: string } | null
    }
  | { kind: 'off'; offM: number; road: string | null }

/**
 * Kartu + suara pemandu arah. Tiap manuver diumumkan sekali per trip (300 m, 100 m, sekarang, lalu "Lurus terus"
 * sesudah belok); daftar yang sudah
 * diumumkan dikosongkan saat `routeKey` berganti (pola `useSignAlerts`). null = kartu disembunyikan.
 * Keluar dari rute (> OFF_ROUTE_M selama OFF_ROUTE_MS sambil jalan): nada peringatan + "Keluar dari rute. Kembali ke
 * HR-02" sekali, lalu "Kembali di rute" sekali saat unit masuk garis lagi. Tidak ada rute ulang otomatis.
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
  /** episode keluar rute yang sedang berjalan (sudah diumumkan): tiap episode cuma satu peringatan + satu "kembali" */
  const offEpisode = useRef(false)
  const unlocked = useSyncExternalStore(onUnlockChange, audioUnlocked, () => false)
  const key = useRef(routeKey)
  if (key.current !== routeKey) {
    key.current = routeKey
    done.current = new Set()
    offSince.current = null
    offEpisode.current = false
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
      if (moving && Date.now() - offSince.current >= OFF_ROUTE_MS && !offEpisode.current) {
        offEpisode.current = true
        setOffRoute(true)
        if (unlocked) {
          play('warning')
          announce(offRouteSpeech(steps[nextStep(steps, at.atM)]?.from ?? null))
        }
      }
      return
    }
    offSince.current = null
    setOffRoute(false)
    const back = offEpisode.current
    offEpisode.current = false
    // suara masih terkunci (halaman dimuat ulang, belum ada tap): jangan tandai, diumumkan dengan jarak terbaru
    // begitu tap pertama membuka suara (`unlocked` memicu efek ini lagi)
    if (!unlocked) return
    const call = maneuverCalls(steps, at.atM, done.current)[0]
    const text = call ? callSpeech(steps, call, dest) : ''
    // ucapan baru memotong yang lama, jadi "Kembali di rute" dan arahan yang jatuh tempo digabung satu kalimat
    if (back) announce(text ? tr('Kembali di rute. {0}', text) : tr('Kembali di rute'))
    else if (text) announce(text)
  }, [at, moving, steps, dest, unlocked])

  if (!at) return null
  const off = at.offM > OFF_ROUTE_M
  // berdiri di luar garis (titik muat di dalam front, parkir): kartu disembunyikan, bukan "Keluar dari rute"
  if (off && !moving) return null
  const i = nextStep(steps, at.atM)
  if (off && offRoute) return { kind: 'off', offM: at.offM, road: steps[i]?.from ?? null }
  const step = steps[i]
  return step
    ? { kind: 'step', step, distM: Math.max(0, step.atM - at.atM), next: nextStepOf(steps, i, dest) }
    : null
}

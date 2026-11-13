import type { UnitActivity, UnitStatus } from '@fms/shared'
import type { Feature } from 'geojson'
import { ACTIVITY_LABEL, reasonText, STATUS_LABEL } from '@/lib/status'

export type TrackPoint = { t: number; lon: number; lat: number; spd: number; hdg: number | null }

/** Rentang status + aktivitas unit dari unit_state_log (ms), urut waktu. */
export type ActivitySpan = {
  from: number
  to: number
  st: UnitStatus
  act: UnitActivity | null
  rs: string | null
  rsName: string | null
}

/** Kelompok warna pita aktivitas di bawah grafik speed playback. */
export const BANDS = ['loading', 'queue', 'dumping', 'travel', 'delay', 'other'] as const
export type Band = (typeof BANDS)[number]

/** Kelompok pita: delay menang atas aktivitas; Operasi dipecah per aktivitas; status lain (Standby, Breakdown, ...) = other. */
export function activityBand(st: UnitStatus, act: UnitActivity | null): Band {
  if (st === 'delay') return 'delay'
  if (st !== 'operating') return 'other'
  switch (act) {
    case 'loading':
      return 'loading'
    case 'dumping':
      return 'dumping'
    case 'queue_load':
    case 'queue_dump':
      return 'queue'
    case 'hauling':
    case 'returning':
    case 'travel':
    case 'spotting':
      return 'travel'
    default:
      return 'other'
  }
}

/** Teks aktivitas untuk tooltip: "Delay S06 Menunggu perintah", "Queue loading", atau nama status. */
export function activityText(s: ActivitySpan): string {
  if (s.st === 'delay') return [STATUS_LABEL.delay, reasonText(s.rs, s.rsName)].filter(Boolean).join(' ')
  if (s.st === 'operating' && s.act) return ACTIVITY_LABEL[s.act]
  return STATUS_LABEL[s.st]
}

/** Rentang yang memuat waktu `t` (rentang urut waktu, cari biner), undefined kalau di celah tanpa log. */
export function spanAt(spans: ActivitySpan[], t: number): ActivitySpan | undefined {
  let lo = 0
  let hi = spans.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const s = spans[mid] as ActivitySpan
    if (t < s.from) hi = mid - 1
    else if (t >= s.to) lo = mid + 1
    else return s
  }
  return undefined
}

/** Skala speed sekuensial (lambat terang, cepat pekat) dalam bucket supaya terbaca. */
export function speedBucket(spd: number) {
  return spd < 5 ? 0 : spd < 15 ? 1 : spd < 25 ? 2 : spd < 35 ? 3 : 4
}

/** Lompatan posisi (restart simulator / GPS hilang) tidak digambar sebagai garis lurus. */
function isJump(a: { t: number; lon: number; lat: number }, b: { t: number; lon: number; lat: number }) {
  const dx = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  const dy = (b.lat - a.lat) * 110_540
  const sec = Math.max(1, (b.t - a.t) / 1000)
  return Math.hypot(dx, dy) / sec > 33 // > ~120 km/jam
}

/** Jejak jadi garis per bucket speed: segmen berurutan dengan bucket sama digabung (12 jam ~8.600 segmen jadi ratusan garis). */
export function trackLines(pts: TrackPoint[]): Feature[] {
  const out: Feature[] = []
  let line: number[][] | null = null
  let bucket = -1
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    if (!a || !b || b.t - a.t > 60_000 || isJump(a, b)) {
      line = null
      continue
    }
    const bk = speedBucket(b.spd)
    if (line && bk === bucket) line.push([b.lon, b.lat])
    else {
      line = [
        [a.lon, a.lat],
        [b.lon, b.lat],
      ]
      bucket = bk
      out.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: line },
        properties: { b: bk },
      })
    }
  }
  return out
}

/** Titik jejak terdekat ke waktu `t` (jejak urut waktu, cari biner). */
export function nearestPoint(pts: TrackPoint[], t: number): TrackPoint | undefined {
  let lo = 0
  let hi = pts.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((pts[mid]?.t ?? 0) < t) lo = mid + 1
    else hi = mid
  }
  const a = pts[lo - 1]
  const b = pts[lo]
  if (!a) return b
  if (!b) return a
  return t - a.t <= b.t - t ? a : b
}

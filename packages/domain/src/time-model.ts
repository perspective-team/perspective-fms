/**
 * Model waktu unit: PA, MA, UA, EU. Lihat docs/03-domain-mining.md bagian 3.
 * W = operating + delay, S = standby, R = breakdown + maintenance, T = W + S + R. Offline tidak dihitung.
 */
import type { UnitStatus } from '@fms/shared'

export type StatusSeconds = Partial<Record<UnitStatus, number>>

export type TimeModel = {
  /** detik kerja (operating + delay) */
  W: number
  S: number
  R: number
  T: number
  delay: number
  offline: number
  /** fraksi 0..1, null kalau penyebut 0 */
  PA: number | null
  MA: number | null
  UA: number | null
  EU: number | null
}

function ratio(a: number, b: number): number | null {
  return b > 0 ? a / b : null
}

export function computeTimeModel(s: StatusSeconds): TimeModel {
  const operating = s.operating ?? 0
  const delay = s.delay ?? 0
  const W = operating + delay
  const S = s.standby ?? 0
  const R = (s.breakdown ?? 0) + (s.maintenance ?? 0)
  const T = W + S + R
  return {
    W,
    S,
    R,
    T,
    delay,
    offline: s.offline ?? 0,
    PA: ratio(W + S, T),
    MA: ratio(W, W + R),
    UA: ratio(W, W + S),
    EU: ratio(W, T),
  }
}

/** Jumlahkan beberapa StatusSeconds (mis. agregat per fleet). */
export function sumStatusSeconds(list: readonly StatusSeconds[]): StatusSeconds {
  const out: StatusSeconds = {}
  for (const item of list) {
    for (const [k, v] of Object.entries(item) as [UnitStatus, number][]) {
      out[k] = (out[k] ?? 0) + v
    }
  }
  return out
}

/** Kelompok model waktu untuk sebuah status. */
export function timeBucket(status: UnitStatus): 'W' | 'S' | 'R' | 'X' {
  switch (status) {
    case 'operating':
    case 'delay':
      return 'W'
    case 'standby':
      return 'S'
    case 'breakdown':
    case 'maintenance':
      return 'R'
    case 'offline':
      return 'X'
  }
}

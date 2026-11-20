/**
 * Model waktu unit: PA, MA, UA, EU. Lihat docs/03-domain-mining.md bagian 3.
 * W = operating + delay, S = standby, R = breakdown + maintenance, T = W + S + R. Offline tidak dihitung.
 * EWH (Effective Working Hours) = jam operating saja (W tanpa delay), dasar produktivitas per jam.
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
  /** detik kerja efektif (EWH) = operating, tanpa delay, standby, perbaikan */
  EWH: number
  /** detik standby yang jatuh di jam hujan (S_hujan), tidak dihitung di penyebut UA */
  SRain: number
  /** fraksi 0..1, null kalau penyebut 0 */
  PA: number | null
  MA: number | null
  UA: number | null
  EU: number | null
}

function ratio(a: number, b: number): number | null {
  return b > 0 ? a / b : null
}

/**
 * `rainStandbyS` = detik standby di jam hujan (S_hujan). Hujan di luar kendali operasi, jadi cuma UA yang
 * memakainya: UA = W / (W + S - S_hujan). PA, MA, EU tidak berubah.
 */
export function computeTimeModel(s: StatusSeconds, rainStandbyS = 0): TimeModel {
  const operating = s.operating ?? 0
  const delay = s.delay ?? 0
  const W = operating + delay
  const S = s.standby ?? 0
  const R = (s.breakdown ?? 0) + (s.maintenance ?? 0)
  const T = W + S + R
  const SRain = Math.min(S, Math.max(0, rainStandbyS))
  return {
    W,
    S,
    R,
    T,
    delay,
    offline: s.offline ?? 0,
    EWH: operating,
    SRain,
    PA: ratio(W + S, T),
    MA: ratio(W, W + R),
    UA: ratio(W, W + S - SRain),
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

/**
 * Detik mesin hidup di antara dua sampel telemetri (cara yang sama dengan interpreter: ignition sampel baru berlaku
 * untuk selang sebelumnya). Selang lebih dari `maxGapS` (data putus) atau data telat/duplikat tidak dihitung.
 */
export function engineSecondsBetween(prevTs: number, ts: number, ignition: boolean, maxGapS = 30): number {
  if (!ignition || prevTs <= 0) return 0
  const gapS = (ts - prevTs) / 1000
  return gapS > 0 && gapS <= maxGapS ? gapS : 0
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

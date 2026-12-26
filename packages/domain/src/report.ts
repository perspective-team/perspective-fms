/**
 * Hitungan laporan murni (tanpa IO): pareto kendala dan produktivitas per jam shift.
 * Lihat docs/03-domain-mining.md bagian Ringkasan & Laporan.
 */
import { fmtTime } from './format'

/** `key` = kunci masalah (`bd:<kategori>` / `dc:<kode delay>`) untuk tindakan perbaikan; null di "Kendala lain". */
export type ParetoItem = { label: string; key: string | null; hours: number; cumPct: number }

/**
 * Urut jam terbesar. Kalau lebih dari `max` kategori, sisanya digabung jadi satu batang `otherLabel`
 * di ujung. `cumPct` = persen kumulatif (0..1) dari total semua kategori.
 */
export function pareto(
  items: readonly { label: string; key?: string; hours: number }[],
  max: number,
  otherLabel: string,
): ParetoItem[] {
  const sorted = items.filter((i) => i.hours > 0).sort((a, b) => b.hours - a.hours)
  const top = sorted.length > max ? sorted.slice(0, max - 1) : sorted
  const rest = sorted.slice(top.length).reduce((a, b) => a + b.hours, 0)
  const bars = rest > 0 ? [...top, { label: otherLabel, key: undefined, hours: rest }] : top
  const total = bars.reduce((a, b) => a + b.hours, 0)
  let cum = 0
  return bars.map((b) => {
    cum += b.hours
    return { label: b.label, key: b.key ?? null, hours: b.hours, cumPct: total > 0 ? cum / total : 0 }
  })
}

export type Improvement = {
  /** jam unit per 24 jam sebelum tindakan (baseline) dan sesudahnya; null kalau jendela belum 1 jam */
  beforePerDay: number
  afterPerDay: number | null
  /** perubahan relatif (0..), negatif = jam kendala turun = membaik */
  deltaPct: number | null
  better: boolean | null
}

/**
 * Peningkatan tindakan perbaikan: jam kendala per 24 jam sebelum (baseline saat tindakan dibuat) vs sesudah
 * (sejak tindakan dibuat). Jendela beda panjang, jadi dibandingkan per hari. Jendela sesudah di bawah 1 jam = belum
 * ada angka.
 */
export function improvement(
  baselineH: number,
  baselineWindowH: number,
  afterH: number,
  afterWindowH: number,
): Improvement {
  const beforePerDay = baselineWindowH > 0 ? (baselineH / baselineWindowH) * 24 : 0
  if (afterWindowH < 1) return { beforePerDay, afterPerDay: null, deltaPct: null, better: null }
  const afterPerDay = (afterH / afterWindowH) * 24
  const deltaPct = beforePerDay > 0 ? (afterPerDay - beforePerDay) / beforePerDay : null
  const better = afterPerDay === beforePerDay ? null : afterPerDay < beforePerDay
  return { beforePerDay, afterPerDay, deltaPct, better }
}

/** Label jam ke-`i` shift: `06-07`. */
export function hourSlotLabels(shiftStart: Date, slots: number): string[] {
  return Array.from({ length: slots }, (_, i) => {
    const a = fmtTime(shiftStart.getTime() + i * 3_600_000).slice(0, 2)
    const b = fmtTime(shiftStart.getTime() + (i + 1) * 3_600_000).slice(0, 2)
    return `${a}-${b}`
  })
}

/**
 * Produktivitas aktual per jam ke-i shift: volume di slot i dibagi jumlah shift yang jam ke-i-nya
 * sudah lewat penuh sebelum `to` (jam yang sedang berjalan tidak dihitung, volumenya juga tidak).
 * Jam yang belum selesai di shift mana pun = null (belum ada angka).
 */
export function perHourSlots(
  rows: readonly { shiftStart: Date; slot: number; volume: number }[],
  shiftStarts: readonly Date[],
  slots: number,
  to: Date,
): (number | null)[] {
  const done = (start: Date, i: number) => start.getTime() + (i + 1) * 3_600_000 <= to.getTime()
  return Array.from({ length: slots }, (_, i) => {
    const n = shiftStarts.filter((s) => done(s, i)).length
    if (n === 0) return null
    return rows.filter((r) => r.slot === i && done(r.shiftStart, i)).reduce((a, r) => a + r.volume, 0) / n
  })
}

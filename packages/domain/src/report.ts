/**
 * Hitungan laporan murni (tanpa IO): pareto kendala dan produktivitas per jam shift.
 * Lihat docs/03-domain-mining.md bagian Ringkasan & Laporan.
 */
import { fmtTime } from './format'
import { productionDaysBetween, type ShiftSchedule } from './shift'

const HOUR_MS = 3_600_000
/** Hari produksi terpanjang 25 jam (hari ganti jadwal). Rentang yang lebih panjang digambar per hari. */
const MAX_HOURLY_MS = 26 * HOUR_MS

export type ChartSlots = {
  daily: boolean
  /** hari produksi yang tersentuh rentang */
  days: { start: Date; end: Date }[]
  /** awal tiap batang: jam sejak awal hari produksi, atau hari produksi kalau `daily` */
  starts: Date[]
  /** batang untuk ritase di jam ke-`hour` sejak awal hari produksi ke-`day` */
  indexOf: (day: number, hour: number) => number
  /** awal jam ke-i untuk grafik per jam; `daily` = jam hari terakhir (nilainya rata-rata per hari) */
  hours: Date[]
}

/**
 * Batang grafik Ringkasan untuk [from, to). Semua jam ada walau tanpa ritase, dan dikenali dari urutannya, bukan
 * label jamnya: hari 25 jam mengulang satu label.
 */
export function chartSlots(schedule: ShiftSchedule, from: Date, to: Date): ChartSlots {
  const days = productionDaysBetween(schedule, from, to).map(({ start, end }) => ({ start, end }))
  const hoursOf = (d: { start: Date; end: Date }) =>
    Array.from(
      { length: Math.ceil((d.end.getTime() - d.start.getTime()) / HOUR_MS) },
      (_, h) => new Date(d.start.getTime() + h * HOUR_MS),
    )
  if (to.getTime() - from.getTime() > MAX_HOURLY_MS) {
    const longest = Math.max(...days.map((d) => hoursOf(d).length))
    const last = days.at(-1)?.start.getTime() ?? 0
    return {
      daily: true,
      days,
      starts: days.map((d) => d.start),
      indexOf: (day) => day,
      hours: Array.from({ length: longest }, (_, h) => new Date(last + h * HOUR_MS)),
    }
  }
  const index = new Map<string, number>()
  const starts: Date[] = []
  days.forEach((d, day) => {
    hoursOf(d).forEach((start, hour) => {
      if (start.getTime() + HOUR_MS <= from.getTime() || start.getTime() >= to.getTime()) return
      index.set(`${day}:${hour}`, starts.length)
      starts.push(start)
    })
  })
  return {
    daily: false,
    days,
    starts,
    indexOf: (day, hour) => index.get(`${day}:${hour}`) ?? -1,
    hours: starts,
  }
}

/** Berapa hari produksi (`starts`) yang jam ke-`hour`-nya tersentuh [from, to): pembagi rata-rata per hari. */
export function daysWithHour(starts: readonly Date[], hour: number, from: Date, to: Date): number {
  return starts.filter((s) => {
    const t = s.getTime() + hour * HOUR_MS
    return t + HOUR_MS > from.getTime() && t < to.getTime()
  }).length
}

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

/**
 * Laporan hauling internal/eksternal: plan bulanan dibagi rata ke jam kerja, dan pembagian waktu + BBM truk
 * ke kelompok tempat dia mengangkut. Murni, tanpa IO. Lihat docs/03-domain-mining.md bagian "Hauling per kelompok".
 */
import type { HaulGroup, HaulPlan } from '@fms/shared'
import { ishomaWindowFor, productionDaysBetween, type ShiftSchedule, shiftsBetween } from './shift'

const H = 3_600_000

export type PlanSlot = {
  start: Date
  end: Date
  /** hari produksi `YYYY-MM-DD` */
  date: string
  /** bagian plan bulan itu untuk jam ini (0 di jam istirahat) */
  share: number
}

/**
 * Jam-jam di semua hari produksi yang beririsan `[from, to)`. Plan bulan / jumlah hari / jam kerja hari itu.
 * Jam istirahat = satu jam di tengah jendela ISHOMA tiap shift (11.30 sampai 13.30 = jam 12), plan-nya nol.
 */
export function planSlots(
  schedule: ShiftSchedule,
  from: Date,
  to: Date,
  ishomaWindowMin: number,
): PlanSlot[] {
  const out: PlanSlot[] = []
  for (const day of productionDaysBetween(schedule, from, to)) {
    const breaks = shiftsBetween(schedule, day.start, day.end).flatMap((s) => {
      const w = ishomaWindowMin > 0 ? ishomaWindowFor(schedule, s, ishomaWindowMin) : null
      return w ? [(w.start.getTime() + w.end.getTime()) / 2] : []
    })
    const slots: { start: number; end: number; rest: boolean }[] = []
    for (let t = day.start.getTime(); t < day.end.getTime(); t += H) {
      const end = Math.min(t + H, day.end.getTime())
      slots.push({ start: t, end, rest: breaks.some((b) => b >= t && b < end) })
    }
    const work = slots.reduce((a, s) => a + (s.rest ? 0 : s.end - s.start), 0)
    const [y, m] = day.date.split('-').map(Number) as [number, number]
    const perMs = work > 0 ? 1 / new Date(Date.UTC(y, m, 0)).getUTCDate() / work : 0
    for (const s of slots)
      out.push({
        start: new Date(s.start),
        end: new Date(s.end),
        date: day.date,
        share: s.rest ? 0 : (s.end - s.start) * perMs,
      })
  }
  return out
}

/** Bagian slot yang jatuh di `[from, to)`: jam berjalan dihitung sebagian. */
export function slotShareIn(s: PlanSlot, from: Date, to: Date): number {
  const ms = Math.min(s.end.getTime(), to.getTime()) - Math.max(s.start.getTime(), from.getTime())
  return ms > 0 ? s.share * (ms / (s.end.getTime() - s.start.getTime())) : 0
}

export type PlanMetric = 'productionTon' | 'fuelL' | 'ewhH'

/** Plan satu angka di `[from, to)`. null kalau ada bulan di rentang itu yang belum punya plan (jangan menebak). */
export function planIn(
  plans: readonly HaulPlan[],
  metric: PlanMetric,
  slots: readonly PlanSlot[],
  from: Date,
  to: Date,
): number | null {
  const byMonth = new Map(plans.map((p) => [p.month, p[metric]]))
  let sum = 0
  for (const s of slots) {
    const share = slotShareIn(s, from, to)
    if (share === 0) continue
    const v = byMonth.get(s.date.slice(0, 7))
    if (v == null) return null
    sum += v * share
  }
  return sum
}

/** Plan fuel ratio (liter per ton km) di `[from, to)`: total liter / total ton km, bukan rata-rata rasio. */
export function planFuelRatio(
  plans: readonly HaulPlan[],
  slots: readonly PlanSlot[],
  from: Date,
  to: Date,
): number | null {
  const byMonth = new Map(plans.map((p) => [p.month, p]))
  let liter = 0
  let tonKm = 0
  for (const s of slots) {
    const share = slotShareIn(s, from, to)
    if (share === 0) continue
    const p = byMonth.get(s.date.slice(0, 7))
    if (!p?.fuelL || !p.fuelRatio) return null
    liter += p.fuelL * share
    tonKm += (p.fuelL / p.fuelRatio) * share
  }
  return tonKm > 0 ? liter / tonKm : null
}

export type HaulTrips = { unitId: string; group: HaulGroup | null; distanceM: number }

/**
 * Bagian (0..1) waktu dan BBM tiap truk yang masuk kelompok `group`. Truk bisa mengangkut internal dan eksternal di
 * periode yang sama, jadi dibagi menurut jarak angkutnya. Truk tanpa ritase ikut kelompok fleet/unitnya.
 */
export function haulWeights(
  group: HaulGroup,
  trips: readonly HaulTrips[],
  units: readonly { unitId: string; group: HaulGroup | null }[],
): Map<string, number> {
  const all = new Map<string, number>()
  const own = new Map<string, number>()
  for (const t of trips) {
    // jarak 0 (GPS putus) tetap dihitung kecil supaya truknya tidak hilang
    const d = Math.max(1, t.distanceM)
    all.set(t.unitId, (all.get(t.unitId) ?? 0) + d)
    if (t.group === group) own.set(t.unitId, (own.get(t.unitId) ?? 0) + d)
  }
  const out = new Map<string, number>()
  for (const u of units) {
    const total = all.get(u.unitId)
    const w = total ? (own.get(u.unitId) ?? 0) / total : u.group === group ? 1 : 0
    if (w > 0) out.set(u.unitId, w)
  }
  return out
}

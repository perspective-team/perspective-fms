/** Plan hauling bulanan (Excel klien): plan sampai sekarang, plan harian/per jam, dan capaian. Lihat docs/03 bagian 3. */
import { currentShiftSchedule, productionDayIn, type ShiftSchedule, shiftAtIn } from './shift'

export type HaulPlanPace = {
  /** jumlah hari di bulan itu */
  days: number
  /** hari produksi yang sudah lewat di `at`, hari berjalan dihitung sebagian */
  elapsedDays: number
  /** ton */
  perDay: number
  perHour: number
  toDate: number
}

/**
 * Pecahan plan satu bulan (`YYYY-MM`) di instan `at`. Bulan ikut `shift_date`: 1 Januari 03:00 masih Desember.
 * Plan untuk rentang [a, b) = `toDate` di b dikurangi `toDate` di a, dijumlah per bulan yang tersentuh.
 */
export function haulPlanPace(
  plan: { month: string; planTon: number },
  at: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): HaulPlanPace {
  const [y, m] = plan.month.split('-').map(Number)
  const days = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate()
  const date = shiftAtIn(schedule, at).shiftDate
  const current = date.slice(0, 7)
  let elapsedDays = current < plan.month ? 0 : days
  if (current === plan.month) {
    const day = productionDayIn(schedule, date)
    const part = (at.getTime() - day.start.getTime()) / (day.end.getTime() - day.start.getTime())
    elapsedDays = Number(date.slice(8)) - 1 + part
  }
  const perDay = plan.planTon / days
  return { days, elapsedDays, perDay, perHour: perDay / 24, toDate: perDay * elapsedDays }
}

/** Bulan produksi (`YYYY-MM`) yang tersentuh rentang [from, to). */
export function haulPlanMonths(
  from: Date,
  to: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): string[] {
  const monthOf = (at: number) => shiftAtIn(schedule, new Date(at)).shiftDate.slice(0, 7)
  const last = monthOf(Math.max(from.getTime(), to.getTime() - 1))
  const months: string[] = []
  for (let m = monthOf(from.getTime()); m <= last; ) {
    months.push(m)
    const [y, mo] = m.split('-').map(Number)
    m = new Date(Date.UTC(y ?? 1970, mo ?? 1, 1)).toISOString().slice(0, 7)
  }
  return months
}

/** Plan (ton) untuk rentang [from, to). null kalau salah satu bulannya belum punya plan, supaya tidak terlihat kekecilan. */
export function haulPlanBetween(
  plans: readonly { month: string; planTon: number }[],
  from: Date,
  to: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): number | null {
  let total = 0
  for (const month of haulPlanMonths(from, to, schedule)) {
    const plan = plans.find((p) => p.month === month)
    if (!plan) return null
    total += haulPlanPace(plan, to, schedule).toDate - haulPlanPace(plan, from, schedule).toDate
  }
  return total
}

/** Capaian (pecahan) dan selisih (aktual - plan). null kalau salah satunya belum ada. */
export function haulAchievement(
  planTon: number | null,
  actualTon: number | null,
): { pct: number | null; diff: number | null } {
  if (!planTon || actualTon === null) return { pct: null, diff: null }
  return { pct: actualTon / planTon, diff: actualTon - planTon }
}

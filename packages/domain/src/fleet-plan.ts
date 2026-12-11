/**
 * Angka perencanaan fleet dari graf jalan: port 1:1 `tools/master/generate_master.py` (blok kalibrasi).
 * Dipakai Setting fleet (pratinjau + simpan) dan tes kalibrasi. Lihat docs/03-domain-mining.md bagian 5.
 */
import type { FleetCalibration } from '@fms/shared'
import type { EdgeRef, RoadGraph } from './graph'
import { JOB_EFF, matchFactor, productivityPerHour, queueMinPerCycle } from './match-factor'

/** Faktor percepatan/perlambatan, simpang, papasan. */
export const EFF_SPEED = 0.86
/** Jam efektif per shift untuk perkiraan per shift (site.json `effective_hours_plan`). */
export const PLAN_HOURS = 9.5

/** Bentuk `equipment-models.json > speed` (km/jam). */
export type TruckSpeedSpec = {
  loaded_flat: number
  loaded_up8: number
  empty_flat: number
  empty_up8: number
  down_loaded_max: number
  down_empty_max: number
}

/** Satu ruas rute: panjang, batas speed, grade searah perjalanan (%). */
export type PlanStep = { lengthM: number; speedLimitKmh: number; gradePct: number }

export function planSteps(g: RoadGraph, refs: readonly EdgeRef[]): PlanStep[] {
  return refs.map((r) => {
    const e = g.edges.get(r.edge)
    if (!e) throw new Error(`Edge ${r.edge} tidak ada di graf`)
    const grade = e.grade_pct ?? 0
    return {
      lengthM: e.length_m,
      speedLimitKmh: e.speed_limit_kmh,
      gradePct: r.dir === 'forward' ? grade : -grade,
    }
  })
}

/** Kecepatan rencana truk di grade tertentu (km/jam), minimal 8. */
export function planSpeedKmh(s: TruckSpeedSpec, gradePct: number, loaded: boolean): number {
  const flat = loaded ? s.loaded_flat : s.empty_flat
  const up8 = loaded ? s.loaded_up8 : s.empty_up8
  let v: number
  if (gradePct > 1.5) v = flat - ((flat - up8) * Math.min(gradePct, 10)) / 8
  else if (gradePct < -1.5) v = Math.min(flat, loaded ? s.down_loaded_max : s.down_empty_max)
  else v = flat
  return Math.max(v, 8)
}

/** Waktu tempuh rencana (menit). */
export function travelMinutes(steps: readonly PlanStep[], s: TruckSpeedSpec, loaded: boolean): number {
  let t = 0
  for (const st of steps) {
    const v = Math.min(planSpeedKmh(s, st.gradePct, loaded), st.speedLimitKmh) * EFF_SPEED
    t += (st.lengthM / 1000 / v) * 60
  }
  return t
}

export type FleetCycleBase = {
  passes: number
  loadMin: number
  haulLoadedMin: number
  dumpMin: number
  returnEmptyMin: number
  cycleMinNoQueue: number
  haulKm: number
}

/** Waktu muat per truk bawaan front yang belum diisi (menit). Front loading tanpa excavator: diisi per front. */
export const DEFAULT_LOAD_MIN = 3.5

export function fleetCycleBase(p: {
  /** waktu muat per truk (menit), dari front loading */
  loadMin: number
  /** jumlah bucket, cuma untuk riwayat kalibrasi lama; fleet front = 0 */
  passes?: number
  truckDumpS: number
  speeds: TruckSpeedSpec
  haul: readonly PlanStep[]
  ret: readonly PlanStep[]
}): FleetCycleBase {
  const loadMin = p.loadMin
  const haulLoadedMin = travelMinutes(p.haul, p.speeds, true)
  const returnEmptyMin = travelMinutes(p.ret, p.speeds, false)
  const dumpMin = (p.truckDumpS + 25) / 60
  return {
    passes: p.passes ?? 0,
    loadMin,
    haulLoadedMin,
    dumpMin,
    returnEmptyMin,
    cycleMinNoQueue: loadMin + haulLoadedMin + dumpMin + returnEmptyMin,
    haulKm: p.haul.reduce((a, s) => a + s.lengthM, 0) / 1000,
  }
}

export type FleetPlanFigures = {
  trucks: number
  mf: number
  productivityPerHour: number
  perShiftEst: number
  ritasePerTruckPerShift: number
  queueMin: number
  hangMin: number
  fuelRatioEst: number | null
}

export function fleetPlanFigures(
  base: Pick<FleetCycleBase, 'loadMin' | 'cycleMinNoQueue'>,
  p: { trucks: number; payload: number; truckWorkingLph: number; loaderWorkingLph: number; hours?: number },
): FleetPlanFigures {
  const hours = p.hours ?? PLAN_HOURS
  const n = Math.max(0, p.trucks)
  const lp = { trucks: n, loadMin: base.loadMin, cycleMinNoQueue: base.cycleMinNoQueue, payload: p.payload }
  const mf = matchFactor(lp)
  const rate = n > 0 ? productivityPerHour(lp, JOB_EFF) : 0
  const queueMin = n > 0 ? queueMinPerCycle(lp) : 0
  const hangMin = n > 0 ? Math.max(0, base.cycleMinNoQueue - n * base.loadMin) : 0
  const ritase = n > 0 && p.payload > 0 ? (rate / p.payload / n) * hours : 0
  const fuelLph = n * p.truckWorkingLph + p.loaderWorkingLph * (n > 0 ? 0.55 + 0.45 * Math.min(mf, 1) : 0.2)
  return {
    trucks: n,
    mf,
    productivityPerHour: rate,
    perShiftEst: rate * hours,
    ritasePerTruckPerShift: ritase,
    queueMin,
    hangMin,
    fuelRatioEst: rate > 0 ? fuelLph / rate : null,
  }
}

/** Pembulatan ala Python `round(x, d)` (kecuali nilai tepat setengah). */
export function roundTo(x: number, digits: number): number {
  if (digits >= 0) return Number(x.toFixed(digits))
  const f = 10 ** -digits
  return Math.round(x / f) * f
}

export function toCalibration(
  base: FleetCycleBase,
  plan: FleetPlanFigures,
  meta: { truckModel: string; unitLabel: string; note: string },
): FleetCalibration {
  return {
    truck_model: meta.truckModel,
    trucks: plan.trucks,
    passes_per_truck: base.passes,
    haul_km: roundTo(base.haulKm, 2),
    load_min: roundTo(base.loadMin, 1),
    haul_loaded_min: roundTo(base.haulLoadedMin, 1),
    dump_min: roundTo(base.dumpMin, 1),
    return_empty_min: roundTo(base.returnEmptyMin, 1),
    cycle_time_min_no_queue: roundTo(base.cycleMinNoQueue, 1),
    match_factor: roundTo(plan.mf, 2),
    queue_min_per_cycle_est: roundTo(plan.queueMin, 1),
    loader_hang_min_per_truck_cycle_est: roundTo(plan.hangMin, 1),
    productivity_per_hour: roundTo(plan.productivityPerHour, 0),
    unit: meta.unitLabel,
    per_shift_est: roundTo(plan.perShiftEst, -1),
    ritase_per_truck_per_shift: roundTo(plan.ritasePerTruckPerShift, 1),
    fuel_ratio_est: plan.fuelRatioEst === null ? null : roundTo(plan.fuelRatioEst, 2),
    note: meta.note,
  }
}

/**
 * Model truk untuk angka perencanaan: model terbanyak di antara truk (seri: kode terkecil);
 * tanpa truk, model pertama (urut kode) yang punya payload material itu. `loaderPasses` (alur lama excavator)
 * membatasi ke model yang bisa dimuat alat muat itu; `null` = semua model.
 */
export function dominantTruckModel(
  truckModels: readonly string[],
  loaderPasses: Record<string, number> | null,
  payloads: Record<string, Record<string, number>>,
  material: string,
): string | null {
  if (truckModels.length > 0) {
    const count = new Map<string, number>()
    for (const m of truckModels) count.set(m, (count.get(m) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null
  }
  const candidates = loaderPasses ? Object.keys(loaderPasses) : Object.keys(payloads).sort()
  for (const model of candidates) {
    if ((payloads[model]?.[material] ?? 0) > 0) return model
  }
  return null
}

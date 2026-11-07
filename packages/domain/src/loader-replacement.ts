/**
 * Cari pengganti excavator breakdown: kandidat alat muat untuk fleet aktif, dan kalibrasi fleet selama diganti
 * (rute dan titik muat/buang tetap, cuma waktu muat yang berubah). Lihat docs/03-domain-mining.md bagian 5.
 */
import type { FleetCalibration, UnitStatus } from '@fms/shared'
import { type FleetCycleBase, fleetPlanFigures, toCalibration } from './fleet-plan'
import { matchFactor } from './match-factor'

/** Siklus fleet dengan alat muat lain: waktu muat baru, angkut/buang/kembali dari kalibrasi tersimpan. */
export function loaderSwapBase(
  cal: FleetCalibration,
  loader: { passes: number; loaderCycleS: number },
): FleetCycleBase {
  // rumus waktu muat sama dengan fleetCycleBase (Setting fleet)
  const loadMin = (loader.passes * loader.loaderCycleS + 35) / 60
  return {
    passes: loader.passes,
    loadMin,
    haulLoadedMin: cal.haul_loaded_min,
    dumpMin: cal.dump_min,
    returnEmptyMin: cal.return_empty_min,
    cycleMinNoQueue: cal.cycle_time_min_no_queue - cal.load_min + loadMin,
    haulKm: cal.haul_km,
  }
}

export function loaderSwapCalibration(
  cal: FleetCalibration,
  loader: { passes: number; loaderCycleS: number },
  p: { trucks: number; payload: number; truckWorkingLph: number; loaderWorkingLph: number; note: string },
): FleetCalibration {
  const base = loaderSwapBase(cal, loader)
  const plan = fleetPlanFigures(base, p)
  return toCalibration(base, plan, { truckModel: cal.truck_model, unitLabel: cal.unit, note: p.note })
}

export type LoaderTarget = {
  id: string
  name: string
  loaderUnitId: string
  /** model truk di fleet (kosong: model kalibrasi) */
  truckModels: string[]
  calibration: FleetCalibration
  /** truk fleet yang dihitung di MF (tanpa breakdown/maintenance) */
  workingTrucks: number
}

export type LoaderOption = {
  unitId: string
  modelId: string
  passes: Record<string, number>
  cycleS: number | null
  status: UnitStatus | null
  location: string | null
  /** fleet aktif yang sekarang memakai excavator ini */
  fleet: { id: string; name: string; truckIds: string[] } | null
}

export type LoaderCandidate = Omit<LoaderOption, 'fleet'> & {
  group: 'idle' | 'other_fleet'
  source: { fleetId: string; fleetName: string; trucks: number } | null
  loadMinAfter: number
  targetMfAfter: number
}

export type LoaderUnavailableReason = 'model_incompatible' | 'breakdown' | 'offline' | 'maintenance'

export type LoaderReplacementPlan = {
  context: { trucks: number }
  candidates: LoaderCandidate[]
  unavailable: { unitId: string; modelId: string; reason: LoaderUnavailableReason }[]
}

const UNAVAILABLE: readonly UnitStatus[] = ['breakdown', 'maintenance', 'offline']
const DEFAULT_CYCLE_S = 28

export function planLoaderReplacement(p: {
  target: LoaderTarget
  options: readonly LoaderOption[]
}): LoaderReplacementPlan {
  const { target } = p
  const models = target.truckModels.length > 0 ? target.truckModels : [target.calibration.truck_model]
  const candidates: LoaderCandidate[] = []
  const unavailable: LoaderReplacementPlan['unavailable'] = []
  for (const o of p.options) {
    if (o.unitId === target.loaderUnitId) continue
    if (!models.every((m) => (o.passes[m] ?? 0) > 0)) {
      unavailable.push({ unitId: o.unitId, modelId: o.modelId, reason: 'model_incompatible' })
      continue
    }
    if (o.status && UNAVAILABLE.includes(o.status)) {
      unavailable.push({ unitId: o.unitId, modelId: o.modelId, reason: o.status as LoaderUnavailableReason })
      continue
    }
    const base = loaderSwapBase(target.calibration, {
      passes: o.passes[target.calibration.truck_model] ?? (o.passes[models[0] as string] as number),
      loaderCycleS: o.cycleS ?? DEFAULT_CYCLE_S,
    })
    const { fleet, ...rest } = o
    candidates.push({
      ...rest,
      group: fleet ? 'other_fleet' : 'idle',
      source: fleet ? { fleetId: fleet.id, fleetName: fleet.name, trucks: fleet.truckIds.length } : null,
      loadMinAfter: base.loadMin,
      targetMfAfter: matchFactor({
        trucks: target.workingTrucks,
        loadMin: base.loadMin,
        cycleMinNoQueue: base.cycleMinNoQueue,
      }),
    })
  }
  candidates.sort((a, b) => {
    if (a.group !== b.group) return a.group === 'idle' ? -1 : 1
    const d = (a.source?.trucks ?? 0) - (b.source?.trucks ?? 0)
    return d || (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0)
  })
  unavailable.sort((a, b) => (a.unitId < b.unitId ? -1 : 1))
  return { context: { trucks: target.workingTrucks }, candidates, unavailable }
}

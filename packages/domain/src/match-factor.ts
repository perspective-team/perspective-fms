/**
 * Match factor, produktivitas, dan saran dispatch. Lihat docs/03-domain-mining.md bagian 5.
 */
import type { UnitStatus } from '@fms/shared'

export const JOB_EFF = 0.83

/**
 * Status yang membuat unit tidak dihitung di MF, antri, produksi perkiraan, dan saran dispatch (sedang tidak
 * bisa kerja). Offline tetap dihitung: sinyal hilang, unit biasanya masih kerja.
 */
export const OUT_OF_SERVICE_STATUSES: readonly UnitStatus[] = ['breakdown', 'maintenance']

export const isOutOfService = (st: UnitStatus | null | undefined): boolean =>
  !!st && OUT_OF_SERVICE_STATUSES.includes(st)

/** Pisahkan truk fleet: yang dihitung (urutan dipertahankan) dan yang sedang breakdown/maintenance. */
export function splitWorkingTrucks<T extends string>(
  ids: readonly T[],
  statusOf: (id: T) => UnitStatus | null | undefined,
): { working: T[]; out: T[] } {
  const working: T[] = []
  const out: T[] = []
  for (const id of ids) (isOutOfService(statusOf(id)) ? out : working).push(id)
  return { working, out }
}
export const MF_BAND: readonly [number, number] = [0.85, 1.15]

export type FleetLoadParams = {
  trucks: number
  /** waktu muat per truk (menit) */
  loadMin: number
  /** cycle time truk tanpa antri (menit) */
  cycleMinNoQueue: number
  /** payload per rit (BCM / ton) */
  payload: number
  loaders?: number
}

/** MF = (truk x waktu muat) / (excavator x CT tanpa antri). */
export function matchFactor(
  p: Pick<FleetLoadParams, 'trucks' | 'loadMin' | 'cycleMinNoQueue' | 'loaders'>,
): number {
  const loaders = p.loaders ?? 1
  if (p.trucks <= 0 || loaders <= 0 || p.cycleMinNoQueue <= 0) return 0
  return (p.trucks * p.loadMin) / (loaders * p.cycleMinNoQueue)
}

export type MfBand = 'idle' | 'under' | 'balanced' | 'over'

export function classifyMatchFactor(mf: number, band: readonly [number, number] = MF_BAND): MfBand {
  if (mf <= 0) return 'idle'
  if (mf < band[0]) return 'under'
  if (mf > band[1]) return 'over'
  return 'balanced'
}

/** Produktivitas per jam: excavator jadi batas kalau MF >= 1, truk jadi batas kalau MF < 1. */
export function productivityPerHour(p: FleetLoadParams, jobEff = JOB_EFF): number {
  if (p.trucks <= 0 || p.loadMin <= 0) return 0
  const loaders = p.loaders ?? 1
  const mf = matchFactor(p)
  if (mf >= 1) return loaders * (60 / p.loadMin) * p.payload * jobEff
  return p.trucks * (60 / p.cycleMinNoQueue) * p.payload * jobEff
}

/** Perkiraan antri per rit (menit) saat kelebihan truk: truk x waktu muat - CT. */
export function queueMinPerCycle(p: FleetLoadParams): number {
  const loaders = p.loaders ?? 1
  return Math.max(0, (p.trucks * p.loadMin) / loaders - p.cycleMinNoQueue)
}

/** Perkiraan excavator nunggu per siklus truk (menit) saat kekurangan truk. */
export function loaderHangMinPerCycle(p: FleetLoadParams): number {
  if (p.trucks <= 0) return 0
  const loaders = p.loaders ?? 1
  return Math.max(0, (p.cycleMinNoQueue * loaders) / p.trucks - p.loadMin)
}

export type FleetSnapshot = FleetLoadParams & {
  id: string
  /** truk yang bisa dipindah, urutan prioritas (paling cocok dipindah duluan) */
  movableTruckIds: readonly string[]
  /** kelas/model truk fleet ini, saran hanya antar fleet dengan kelas cocok */
  truckModel: string
  /** model truk yang bisa dimuat excavator fleet ini */
  /** model truk yang bisa dimuat alat muat fleet ini; null = tanpa excavator (fleet dikunci front), semua model */
  acceptsTruckModels: readonly string[] | null
  material: string
  active: boolean
}

export type FleetFigures = { mf: number; prodPerHour: number; queueMin: number; hangMin: number }

export type RebalanceSuggestion = {
  fromFleetId: string
  toFleetId: string
  unitIds: string[]
  before: { from: FleetFigures; to: FleetFigures }
  after: { from: FleetFigures; to: FleetFigures }
  gainPerHour: number
}

export function fleetFigures(p: FleetLoadParams): FleetFigures {
  return {
    mf: matchFactor(p),
    prodPerHour: productivityPerHour(p),
    queueMin: queueMinPerCycle(p),
    hangMin: loaderHangMinPerCycle(p),
  }
}

/**
 * Cari saran pindah 1 sampai `maxMove` truk dari fleet kelebihan (MF > band atas) ke fleet kekurangan
 * (MF < band bawah). Pilih kenaikan produksi total terbesar, dengan syarat excavator di fleet asal
 * tetap sibuk (MF sesudah >= 1), supaya saran tidak sekadar memindahkan masalah.
 */
export function suggestRebalance(
  fleets: readonly FleetSnapshot[],
  opts: { maxMove?: number; minGainPerHour?: number; band?: readonly [number, number] } = {},
): RebalanceSuggestion | null {
  const maxMove = opts.maxMove ?? 3
  const minGain = opts.minGainPerHour ?? 20
  const band = opts.band ?? MF_BAND
  let best: RebalanceSuggestion | null = null

  for (const from of fleets) {
    if (!from.active || matchFactor(from) <= band[1]) continue
    for (const to of fleets) {
      if (to.id === from.id || !to.active) continue
      if (matchFactor(to) >= band[0]) continue
      if (
        (to.acceptsTruckModels && !to.acceptsTruckModels.includes(from.truckModel)) ||
        to.material !== from.material
      )
        continue

      const toAsFrom: FleetLoadParams = {
        ...to,
        // truk yang datang memakai waktu muat & payload sesuai modelnya; demo: model sama
        loadMin: to.truckModel === from.truckModel || to.trucks === 0 ? to.loadMin : from.loadMin,
      }
      const beforeFrom = fleetFigures(from)
      const beforeTo = fleetFigures(toAsFrom)
      const limit = Math.min(maxMove, from.movableTruckIds.length, from.trucks - 1)
      for (let k = 1; k <= limit; k++) {
        const afterFromP = { ...from, trucks: from.trucks - k }
        const afterToP = { ...toAsFrom, trucks: to.trucks + k }
        const afterFrom = fleetFigures(afterFromP)
        const afterTo = fleetFigures(afterToP)
        if (afterFrom.mf < 1) continue
        const gain =
          afterFrom.prodPerHour + afterTo.prodPerHour - (beforeFrom.prodPerHour + beforeTo.prodPerHour)
        if (gain < minGain) continue
        if (!best || gain > best.gainPerHour + 1e-9) {
          best = {
            fromFleetId: from.id,
            toFleetId: to.id,
            unitIds: from.movableTruckIds.slice(0, k),
            before: { from: beforeFrom, to: beforeTo },
            after: { from: afterFrom, to: afterTo },
            gainPerHour: gain,
          }
        }
      }
    }
  }
  return best
}

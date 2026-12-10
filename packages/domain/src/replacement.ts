/**
 * Cari pengganti truk breakdown: kandidat yang bisa dimuat alat muat fleet target, urut paling masuk akal.
 * MF memakai angka kalibrasi fleet (sama dengan papan dispatch dan worker).
 */
import type { UnitStatus } from '@fms/shared'
import { truckFit, UNAVAILABLE_STATUSES } from './fleet-draft'
import { matchFactor, splitWorkingTrucks } from './match-factor'

export type ReplacementFleet = {
  id: string
  name: string
  isActive: boolean
  /** excavator lama (riwayat); fleet dikunci front = null */
  loaderUnitId: string | null
  /** null = tanpa excavator, model truk apa pun boleh asal punya payload material */
  loaderPasses: Record<string, number> | null
  materialCode: string
  loadMin: number
  cycleMinNoQueue: number
  truckIds: string[]
}

export type ReplacementTruck = {
  unitId: string
  modelId: string
  fleetId: string | null
  status: UnitStatus | null
  payloads: Record<string, number>
  etaMin: number | null
  operatorName: string | null
  location: string | null
}

export type ReplacementCandidate = ReplacementTruck & {
  group: 'standby' | 'other_fleet'
  source: { fleetId: string; mfBefore: number; mfAfter: number; short: boolean } | null
  targetMfAfter: number
}

export type UnavailableReason = 'model_incompatible' | 'no_payload' | 'breakdown' | 'offline' | 'maintenance'

export type ReplacementPlan = {
  context: { mfWithout: number; enough: boolean; trucksWithout: number }
  candidates: ReplacementCandidate[]
  unavailable: { unitId: string; modelId: string; reason: UnavailableReason }[]
}

const mfOf = (f: ReplacementFleet, trucks: number) =>
  matchFactor({ trucks, loadMin: f.loadMin, cycleMinNoQueue: f.cycleMinNoQueue })

const byEta = (a: ReplacementTruck, b: ReplacementTruck) => {
  if (a.etaMin === null && b.etaMin !== null) return 1
  if (b.etaMin === null && a.etaMin !== null) return -1
  return (a.etaMin ?? 0) - (b.etaMin ?? 0)
}
const byCode = (a: ReplacementTruck, b: ReplacementTruck) =>
  a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0

export function planReplacement(p: {
  brokenUnitId: string
  target: ReplacementFleet
  fleets: readonly ReplacementFleet[]
  trucks: readonly ReplacementTruck[]
}): ReplacementPlan {
  const { target } = p
  const inTarget = new Set(target.truckIds)
  // truk breakdown/maintenance lain tidak dihitung di MF (sama dengan papan dan worker)
  const statusOf = new Map(p.trucks.map((t) => [t.unitId, t.status]))
  const working = (f: ReplacementFleet) => splitWorkingTrucks(f.truckIds, (id) => statusOf.get(id)).working
  const trucksWithout = working(target).filter((id) => id !== p.brokenUnitId).length
  const mfWithout = mfOf(target, trucksWithout)
  const targetMfAfter = mfOf(target, trucksWithout + 1)
  const fleets = new Map(p.fleets.map((f) => [f.id, f]))

  const candidates: ReplacementCandidate[] = []
  const unavailable: ReplacementPlan['unavailable'] = []
  for (const t of p.trucks) {
    if (t.unitId === p.brokenUnitId || inTarget.has(t.unitId) || t.fleetId === target.id) continue
    const fit = truckFit(t, target.loaderPasses, target.materialCode)
    if (fit !== 'ok') {
      unavailable.push({ unitId: t.unitId, modelId: t.modelId, reason: fit })
      continue
    }
    if (t.status !== null && UNAVAILABLE_STATUSES.includes(t.status)) {
      unavailable.push({ unitId: t.unitId, modelId: t.modelId, reason: t.status as UnavailableReason })
      continue
    }
    const src = t.fleetId ? fleets.get(t.fleetId) : undefined
    if (!t.fleetId || !src) {
      candidates.push({ ...t, group: 'standby', source: null, targetMfAfter })
      continue
    }
    const srcWorking = working(src).length
    const mfBefore = mfOf(src, srcWorking)
    const mfAfter = mfOf(src, Math.max(0, srcWorking - 1))
    candidates.push({
      ...t,
      group: 'other_fleet',
      source: { fleetId: src.id, mfBefore, mfAfter, short: mfAfter < 1 },
      targetMfAfter,
    })
  }

  candidates.sort((a, b) => {
    if (a.group !== b.group) return a.group === 'standby' ? -1 : 1
    if (a.group === 'other_fleet') {
      const d = (b.source?.mfBefore ?? 0) - (a.source?.mfBefore ?? 0)
      if (Math.abs(d) > 1e-9) return d
    }
    return byEta(a, b) || byCode(a, b)
  })
  unavailable.sort((a, b) => (a.unitId < b.unitId ? -1 : 1))

  return { context: { mfWithout, enough: mfWithout >= 1, trucksWithout }, candidates, unavailable }
}

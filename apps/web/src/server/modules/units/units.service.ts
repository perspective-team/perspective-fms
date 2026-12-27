import 'server-only'
import { shiftAt } from '@fms/domain'
import type { MaterialUnit } from '@fms/shared'
import { Errors } from '../../http'
import { cyclesByUnit, fuelByUnit, materials } from '../reports/reports.repository'
import { expectedOperator } from '../tablet/expected-operator'
import { liveUnit } from './live.service'
import {
  lastBreakdownHm,
  lastHmByUnit,
  listUnits,
  openLoginAt,
  unitExists,
  unitShiftStats,
} from './units.repository'

export async function getUnits() {
  return listUnits()
}

/** Statistik shift berjalan satu unit (panel detail). `now` = jam simulasi dari klien/redis. */
export async function getUnitShiftStats(id: string, now: Date) {
  if (!(await unitExists(id))) throw Errors.notFound(`Unit ${id}`)
  const s = shiftAt(now)
  const [stats, hm, login, bd, expected, live] = await Promise.all([
    unitShiftStats(id, s.shiftDate, s.code, s.start, s.end),
    lastHmByUnit(id),
    openLoginAt(id),
    lastBreakdownHm(id),
    expectedOperator(id),
    liveUnit(id),
  ])
  return {
    shiftDate: s.shiftDate,
    shiftCode: s.code,
    ...stats,
    hmLast: hm[0]?.hm ?? null,
    hmBreakdown: bd?.hm ?? null,
    hmBreakdownAt: bd?.reportedAt.toISOString() ?? null,
    hmBreakdownEngineSeconds: bd?.engineSeconds ?? null,
    loginAt: login?.toISOString() ?? null,
    /** dipilih control room, belum login di tablet */
    expectedOperatorId: expected,
    /** berubah tiap detik, jadi tidak ikut event `units` */
    live: live && { fuelLph: live.fuelLph, ts: live.ts },
  }
}

export type UnitSummaryRow = {
  unitId: string
  volume: number | null
  materialUnit: MaterialUnit | null
  fuelUsedL: number | null
  hmLast: number
}

/** Satu baris per unit aktif. Truk: volume ritase sendiri. Unit lain tanpa produksi (excavator tidak dipantau). */
export async function unitsShiftSummary(
  range: { from: Date; to: Date },
  can: { production: boolean; fuel: boolean },
): Promise<UnitSummaryRow[]> {
  const none = Promise.resolve([])
  const [hm, trucks, fuel, mats] = await Promise.all([
    lastHmByUnit(),
    can.production ? cyclesByUnit(range.from, range.to) : none,
    can.fuel ? fuelByUnit(range.from, range.to) : none,
    can.production ? materials() : none,
  ])
  const unitOf = new Map(mats.map((m) => [m.code, m.unit]))
  const prod = new Map<string, { volume: number; code: string }>()
  for (const t of trucks) prod.set(t.unitId, { volume: Number(t.volume), code: t.materialCode })
  const used = new Map(fuel.map((f) => [f.unitId, Number(f.usedL)]))
  return hm.map(({ unitId, hm: hmLast }) => {
    const p = prod.get(unitId)
    return {
      unitId,
      volume: can.production ? (p?.volume ?? 0) : null,
      materialUnit: p ? (unitOf.get(p.code) ?? null) : null,
      fuelUsedL: can.fuel ? (used.get(unitId) ?? 0) : null,
      hmLast,
    }
  })
}

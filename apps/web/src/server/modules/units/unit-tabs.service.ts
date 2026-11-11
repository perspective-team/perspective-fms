import 'server-only'
import { computeTimeModel, fuelRateLph, fuelRatio, shiftAt, type TimeModel } from '@fms/domain'
import type { MaterialUnit } from '@fms/shared'
import type { UnitPeriod } from '@/lib/units'
import { Errors } from '../../http'
import { fuelHourlyUnit, refuels } from '../reports/reports.repository'
import { stateTotals } from './history.repository'
import type { UnitRange } from './unit-period'
import { unitDaily, unitProduction } from './unit-tabs.repository'
import { unitClass } from './units.repository'

export type PeriodOut = { key: UnitPeriod; label: string; from: string; to: string }

const periodOut = (r: UnitRange): PeriodOut => ({
  key: r.key,
  label: r.label,
  from: r.from.toISOString(),
  to: r.to.toISOString(),
})

/** Kelas unit, atau 404. Excavator dinilai dari ritase yang dimuatnya. */
async function loaderOf(id: string): Promise<boolean> {
  const cls = await unitClass(id)
  if (!cls) throw Errors.notFound(`Unit ${id}`)
  return cls === 'excavator'
}

export type UnitPerformance = {
  period: PeriodOut
  asLoader: boolean
  materialUnit: MaterialUnit | null
  ritase: number | null
  volume: number
  ritPerHour: number | null
  avgCycleS: number | null
  model: Pick<TimeModel, 'PA' | 'MA' | 'UA' | 'EU'>
  hours: { operating: number; delay: number; standby: number; breakdown: number }
  phases: {
    queueLoadS: number | null
    loadS: number | null
    haulS: number | null
    queueDumpS: number | null
    dumpS: number | null
    returnS: number | null
  } | null
  daily: { date: string; ritase: number; volume: number }[]
}

export async function unitPerformance(id: string, r: UnitRange): Promise<UnitPerformance> {
  const asLoader = await loaderOf(id)
  const [prod, totals, daily] = await Promise.all([
    unitProduction(id, r.from, r.to, asLoader),
    stateTotals(id, r.from, r.to),
    r.key === '7d' || r.key === '30d' ? unitDaily(id, r.from, r.to, asLoader) : [],
  ])
  const sec = Object.fromEntries(totals.map((t) => [t.status, t.seconds]))
  const m = computeTimeModel(sec)
  return {
    period: periodOut(r),
    asLoader,
    materialUnit: prod.materialUnit,
    ritase: asLoader ? null : prod.ritase,
    volume: prod.volume,
    ritPerHour: !asLoader && m.W > 0 ? prod.ritase / (m.W / 3600) : null,
    avgCycleS: prod.avgCycleS,
    model: { PA: m.PA, MA: m.MA, UA: m.UA, EU: m.EU },
    hours: { operating: sec.operating ?? 0, delay: m.delay, standby: m.S, breakdown: m.R },
    phases: asLoader
      ? null
      : {
          queueLoadS: prod.queueLoadS,
          loadS: prod.loadS,
          haulS: prod.haulS,
          queueDumpS: prod.queueDumpS,
          dumpS: prod.dumpS,
          returnS: prod.returnS,
        },
    daily,
  }
}

export type UnitFuel = {
  period: PeriodOut
  usedL: number
  rateLph: number | null
  lPerUnit: number | null
  materialUnit: MaterialUnit | null
  idleFuelL: number
  bucket: 'hour' | 'day'
  series: { at: string; usedL: number }[]
  refuels: {
    id: number
    ts: string
    liters: number
    hm: number | null
    source: string
    fuelman: string | null
    deviationPct: number | null
  }[]
}

export async function unitFuel(id: string, r: UnitRange): Promise<UnitFuel> {
  const asLoader = await loaderOf(id)
  const [hourly, prod, refs] = await Promise.all([
    fuelHourlyUnit(id, r.from, r.to),
    unitProduction(id, r.from, r.to, asLoader),
    refuels(r.from, r.to, id),
  ])
  const bucket = r.key === '7d' || r.key === '30d' ? 'day' : 'hour'
  const series = new Map<string, number>()
  for (const h of hourly) {
    const at = bucket === 'day' ? shiftAt(h.hour).shiftDate : h.hour.toISOString()
    series.set(at, (series.get(at) ?? 0) + h.usedL)
  }
  const usedL = hourly.reduce((a, h) => a + h.usedL, 0)
  const engineS = hourly.reduce((a, h) => a + h.engineS, 0)
  return {
    period: periodOut(r),
    usedL,
    rateLph: fuelRateLph(usedL, engineS),
    lPerUnit: fuelRatio(usedL, prod.volume),
    materialUnit: prod.materialUnit,
    idleFuelL: hourly.reduce((a, h) => a + h.idleFuelL, 0),
    bucket,
    series: [...series].map(([at, used]) => ({ at, usedL: used })),
    refuels: refs.map((f) => ({
      id: f.id,
      ts: f.ts.toISOString(),
      liters: f.liters,
      hm: f.hm,
      source: f.source,
      fuelman: f.fuelman,
      deviationPct: f.deviationPct,
    })),
  }
}

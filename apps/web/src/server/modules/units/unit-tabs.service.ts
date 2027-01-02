import 'server-only'
import {
  computeTimeModel,
  fuelRateLph,
  fuelRatio,
  shiftAt,
  type TimeModel,
  type UnitReliability,
  unitReliability,
} from '@fms/domain'
import { isLoader, type MaterialUnit } from '@fms/shared'
import type { P2hState } from '@/lib/attendance'
import { type P2hFindingView, p2hFindingViews } from '@/lib/p2h'
import { Errors } from '../../http'
import { p2hState } from '../attendance/attendance.rows'
import { fatigueEvents, fuelHourlyUnit, overspeeds, refuels } from '../reports/reports.repository'
import { rain } from '../weather/weather.repository'
import { type BreakdownHistoryRow, breakdownHistory, stateTotals } from './history.repository'
import type { UnitRange } from './unit-period'
import { sessionsForUnit, unitDaily, unitProduction } from './unit-tabs.repository'
import { unitClass } from './units.repository'

export type PeriodOut = { key: UnitRange['key']; label: string; from: string; to: string }

const periodOut = (r: UnitRange): PeriodOut => ({
  key: r.key,
  label: r.label,
  from: r.from.toISOString(),
  to: r.to.toISOString(),
})

/** Kelas unit, atau 404. Alat muat (excavator/wheel loader) dinilai dari ritase yang dimuatnya. */
async function loaderOf(id: string): Promise<boolean> {
  const cls = await unitClass(id)
  if (!cls) throw Errors.notFound(`Unit ${id}`)
  return isLoader(cls)
}

export type UnitPerformance = {
  period: PeriodOut
  asLoader: boolean
  materialUnit: MaterialUnit | null
  ritase: number | null
  volume: number
  ritPerHour: number | null
  avgCycleS: number | null
  model: Pick<TimeModel, 'PA' | 'UA' | 'EU' | 'EWH'>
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
  const [prod, totals, daily, wet] = await Promise.all([
    unitProduction(id, r.from, r.to, asLoader),
    stateTotals(id, r.from, r.to),
    r.key === '7d' || r.key === '30d' ? unitDaily(id, r.from, r.to, asLoader) : [],
    rain(r.from, r.to, id),
  ])
  const sec = Object.fromEntries(totals.map((t) => [t.status, t.seconds]))
  // standby di jam hujan tidak menurunkan UA, sama dengan Ringkasan
  const m = computeTimeModel(sec, wet.standby[0]?.seconds ?? 0)
  return {
    period: periodOut(r),
    asLoader,
    materialUnit: prod.materialUnit,
    ritase: asLoader ? null : prod.ritase,
    volume: prod.volume,
    ritPerHour: !asLoader && m.W > 0 ? prod.ritase / (m.W / 3600) : null,
    avgCycleS: prod.avgCycleS,
    model: { PA: m.PA, UA: m.UA, EU: m.EU, EWH: m.EWH },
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

export type UnitSafety = {
  period: PeriodOut
  overspeeds: {
    id: number
    startedAt: string
    locationLabel: string | null
    maxSpeedKmh: number
    speedLimitKmh: number
    severity: 'minor' | 'major' | 'critical'
    operatorName: string | null
  }[]
  fatigue: {
    id: number
    createdAt: string
    severity: 'warning' | 'critical'
    locationLabel: string | null
    operatorName: string | null
    status: string
  }[]
  sessions: {
    id: number
    loginAt: string
    logoutAt: string | null
    operatorName: string
    p2h: P2hState
    /** poin X kode stop (P2H tidak lolos) dan poin X yang boleh jalan (perbaiki sesuai tenggat) */
    p2hFailed: P2hFindingView[]
    p2hWarnings: P2hFindingView[]
    fitRisks: string[] | null
  }[]
}

/** `limit` = baris terbaru per daftar, kosong = batas layar. */
export async function unitSafety(id: string, r: UnitRange, limit?: number): Promise<UnitSafety> {
  await loaderOf(id)
  const [over, fat, sess] = await Promise.all([
    overspeeds(r.from, r.to, id, limit),
    fatigueEvents(r.from, r.to, id, limit),
    sessionsForUnit(id, r.from, r.to, limit),
  ])
  return {
    period: periodOut(r),
    overspeeds: over.map((o) => ({
      id: o.id,
      startedAt: o.startedAt.toISOString(),
      locationLabel: o.locationLabel,
      maxSpeedKmh: o.maxSpeedKmh,
      speedLimitKmh: o.speedLimitKmh,
      severity: o.severity,
      operatorName: o.operatorName,
    })),
    fatigue: fat.map((f) => ({
      id: f.id,
      createdAt: f.createdAt.toISOString(),
      severity: f.severity,
      locationLabel: f.locationLabel,
      operatorName: f.operatorName,
      status: f.status,
    })),
    sessions: sess.map((s) => ({
      id: s.id,
      loginAt: s.loginAt.toISOString(),
      logoutAt: s.logoutAt?.toISOString() ?? null,
      operatorName: s.operatorName,
      p2h: p2hState(s.p2h),
      p2hFailed: p2hFindingViews(s.p2h, 'failed'),
      p2hWarnings: p2hFindingViews(s.p2h, 'warnings'),
      fitRisks: s.fitRisks,
    })),
  }
}

export type UnitMaintenance = {
  period: PeriodOut
  reliability: UnitReliability
  breakdowns: (Omit<BreakdownHistoryRow, 'reportedAt' | 'resolvedAt'> & {
    reportedAt: string
    resolvedAt: string | null
    seconds: number
  })[]
}

export async function unitMaintenance(id: string, r: UnitRange, limit?: number): Promise<UnitMaintenance> {
  await loaderOf(id)
  const [rows, totals] = await Promise.all([
    breakdownHistory(id, r.from, r.to, limit),
    stateTotals(id, r.from, r.to),
  ])
  // MTBF: detik kerja = operating + delay (keputusan spec); hanya breakdown yang dilaporkan di periode.
  const workS = totals
    .filter((t) => t.status === 'operating' || t.status === 'delay')
    .reduce((a, t) => a + t.seconds, 0)
  const inPeriod = rows.filter((b) => b.reportedAt >= r.from)
  return {
    period: periodOut(r),
    reliability: unitReliability(
      workS,
      inPeriod.map((b) => ({
        reportedAt: b.reportedAt.getTime(),
        resolvedAt: b.resolvedAt?.getTime() ?? null,
      })),
    ),
    breakdowns: rows.map((b) => ({
      ...b,
      reportedAt: b.reportedAt.toISOString(),
      resolvedAt: b.resolvedAt?.toISOString() ?? null,
      seconds: Math.round(((b.resolvedAt ?? r.to).getTime() - b.reportedAt.getTime()) / 1000),
    })),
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

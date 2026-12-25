import 'server-only'
import {
  chartSlots,
  computeTimeModel,
  crewOfShift,
  currentShiftSchedule,
  fmtNumber,
  fuelRatio,
  haulPlanBetween,
  haulPlanMonths,
  hourSlotLabels,
  pareto,
  perHourSlots,
  rainSeconds,
  rainWindows,
  type ShiftSchedule,
  type StatusSeconds,
  safetyScore,
  shiftByDate,
  shiftsBetween,
  stripRatio,
  sumStatusSeconds,
} from '@fms/domain'
import {
  HAUL_TYPES,
  HAULER_CLASSES,
  type HaulType,
  isHauler,
  isLoader,
  LOADER_CLASSES,
  type MaterialUnit,
  type ShiftCode,
  UNIT_CLASSES,
} from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { tr, trData } from '@/lib/i18n'
import { db } from '../../db'
import { Errors } from '../../http'
import { publishUi } from '../../ops'
import { p2hByShifts } from '../attendance/attendance.repository'
import * as haulPlan from '../haul-plan/haul-plan.repository'
import { effectiveConfig } from '../settings/settings.service'
import * as weather from '../weather/weather.repository'
import { p2hSessionDetail as buildP2hSessionDetail } from './p2h-report'
import { type Period, resolvePeriod } from './period'
import * as repo from './reports.repository'

const CLASS_ORDER: readonly string[] = UNIT_CLASSES
/** unit produksi (PA/UA/EU): hauler + alat muat */
const PRODUCTION_CLASSES: readonly string[] = [...HAULER_CLASSES, ...LOADER_CLASSES]
const isProduction = (cls: string) => isHauler(cls) || isLoader(cls)

/** `rainStandby` = detik standby per unit di jam hujan (S_hujan): UA tidak menghitungnya (03-domain bagian 3). */
function timeModelBy(
  rows: Awaited<ReturnType<typeof repo.statusSecondsByUnit>>,
  rainStandby: readonly { unitId: string; cls: string; seconds: number }[] = [],
) {
  const byUnit = new Map<string, { cls: string; s: StatusSeconds }>()
  for (const r of rows) {
    const cur = byUnit.get(r.unitId) ?? { cls: r.cls, s: {} }
    cur.s[r.status] = (cur.s[r.status] ?? 0) + r.seconds
    byUnit.set(r.unitId, cur)
  }
  const byClass = new Map<string, StatusSeconds[]>()
  for (const { cls, s } of byUnit.values()) byClass.set(cls, [...(byClass.get(cls) ?? []), s])
  const rainOf = (pick: (r: { unitId: string; cls: string }) => boolean) =>
    rainStandby.filter(pick).reduce((a, r) => a + r.seconds, 0)
  const production = sumStatusSeconds(PRODUCTION_CLASSES.flatMap((c) => byClass.get(c) ?? []))
  return {
    overall: computeTimeModel(
      production,
      rainOf((r) => isProduction(r.cls)),
    ),
    perClass: CLASS_ORDER.filter((c) => byClass.has(c)).map((cls) => {
      const s = sumStatusSeconds(byClass.get(cls) ?? [])
      return {
        cls,
        seconds: s,
        model: computeTimeModel(
          s,
          rainOf((r) => r.cls === cls),
        ),
      }
    }),
    perUnit: [...byUnit.entries()].map(([unitId, { cls, s }]) => ({
      unitId,
      cls,
      seconds: s,
      model: computeTimeModel(
        s,
        rainOf((r) => r.unitId === unitId),
      ),
    })),
  }
}

/** Shift yang mulai di dalam `[from, to)` (jam mulai menurut jadwal shift): dasar target periode. */
export function targetShifts(
  p: Pick<Period, 'from' | 'to'>,
  schedule: ShiftSchedule = currentShiftSchedule(),
): { shiftDate: string; shiftCode: ShiftCode }[] {
  return shiftsBetween(schedule, p.from, p.to)
    .filter((s) => s.start.getTime() >= p.from.getTime())
    .map((s) => ({ shiftDate: s.shiftDate, shiftCode: s.code }))
}

/** Jumlahkan ritase dan volume per kunci. */
function sumTrips<K extends object>(
  rows: readonly repo.TripHourRow[],
  keyOf: (t: repo.TripHourRow) => K,
): (K & { volume: number; ritase: number })[] {
  const out = new Map<string, K & { volume: number; ritase: number }>()
  for (const t of rows) {
    const key = keyOf(t)
    const id = JSON.stringify(key)
    const cur = out.get(id) ?? { ...key, volume: 0, ritase: 0 }
    cur.volume += t.volume
    cur.ritase += t.ritase
    out.set(id, cur)
  }
  return [...out.values()]
}

/** Jenis hauling yang dipakai site ini (tab Ringkasan). Kosong = belum ada area dumping yang diklasifikasi. */
export async function haulTypes(): Promise<HaulType[]> {
  const areas = await repo.haulAreas()
  return HAUL_TYPES.filter((t) => areas.some((a) => a.haulType === t))
}

/** Shift tiap unit yang masuk satu jenis hauling, dipotong di batas periode (aturan di `haulUnitShifts`). */
async function haulSpans(p: Period, haul: HaulType): Promise<repo.HaulSpan[]> {
  const shifts = shiftsBetween(currentShiftSchedule(), p.from, p.to)
  const rows = await repo.haulUnitShifts(shifts)
  const windows = shifts.map((s) => ({
    from: new Date(Math.max(s.start.getTime(), p.from.getTime())),
    to: new Date(Math.min(s.end.getTime(), p.to.getTime())),
  }))
  return rows
    .filter((r) => r.haulType === haul)
    .map((r) => ({
      ...(windows[r.shift] as (typeof windows)[number]),
      unitId: r.unitId,
      materialCode: r.materialCode,
    }))
}

/** Jam hujan periode + standby di jam hujan, cuma untuk unit dan shift di `spans`. */
async function rainOfSpans(p: Period, spans: readonly repo.HaulSpan[]) {
  const wet = await weather.spans(p.from, p.to)
  const windows = spans.flatMap((s) =>
    rainWindows(wet, s.from, s.to).map((w) => ({ ...w, unitId: s.unitId })),
  )
  const rows = windows.length > 0 ? await repo.statusSecondsByUnit(p.from, p.to, windows) : []
  return { rainS: rainSeconds(wet, p.from, p.to), standby: rows.filter((r) => r.status === 'standby') }
}

/** `haul` = cuma satu jenis hauling: ritase ikut area dumping, jam dan BBM ikut shift truk (`haulSpans`). */
export async function overview(p: Period, haul?: HaulType) {
  const cfg = loadSiteConfig()
  const classified = await repo.haulAreas()
  const own = classified.filter((a) => a.haulType === haul)
  const areas = haul && own.map((a) => a.id)
  const spans = haul && (await haulSpans(p, haul))
  const slots = chartSlots(currentShiftSchedule(), p.from, p.end ?? p.to)
  const [prod, tgt, trips, fleets, status, loss, bd, fuelMat, mats, fuelUnits, rain, unclassified] =
    await Promise.all([
      repo.productionByMaterial(p.from, p.to, areas),
      // target shift berlaku untuk seluruh site; tab jenis hauling memakai plan bulanan (di bawah)
      haul ? [] : repo.shiftTargets(targetShifts(p)),
      repo.tripsByHour(p.from, p.to, slots.days, areas),
      repo.cycleByFleet(p.from, p.to, areas),
      repo.statusSecondsByUnit(p.from, p.to, spans),
      repo.lossByReason(p.from, p.to, spans),
      repo.breakdownHoursByCategory(p.from, p.to, spans),
      spans ? repo.fuelByMaterialOf(spans) : repo.fuelByFleet(p.from, p.to),
      repo.materials(),
      spans ? repo.fuelByUnitOf(spans) : repo.fuelByUnit(p.from, p.to),
      spans ? rainOfSpans(p, spans) : weather.rain(p.from, p.to),
      classified.length > 0
        ? repo.tripsOutside(
            p.from,
            p.to,
            classified.map((a) => a.id),
          )
        : 0,
    ])
  // material yang punya aktual, target, atau ritase di periode (aktif maupun nonaktif), urut sort lalu kode
  const byMaterial = mats.map((m) => {
    const rows = tgt.filter((t) => t.materialCode === m.code)
    const hours = rows.reduce((a, t) => {
      const s = shiftByDate(t.shiftDate, t.shiftCode)
      return a + (s.end.getTime() - s.start.getTime()) / 3_600_000
    }, 0)
    const target = rows.reduce((a, t) => a + t.target, 0)
    const row = prod.find((x) => x.materialCode === m.code)
    return {
      materialCode: m.code,
      name: m.name,
      unit: m.unit,
      kind: m.kind,
      color: m.color,
      actual: row?.volume ?? 0,
      target,
      targetPerHour: rows.length > 0 && hours > 0 ? target / hours : null,
      ritase: row?.ritase ?? 0,
    }
  })
  if (haul) {
    const plan = haulPlanBetween(await haulPlan.byMonths(haul, haulPlanMonths(p.from, p.to)), p.from, p.to)
    // shortcut: plan tidak menyebut material, jadi cuma dipakai kalau jenis ini mengangkut satu material ton
    const ton = byMaterial.filter((x) => x.unit === 'TON')
    const hauled = ton.filter((x) => x.ritase > 0)
    // belum ada ritase: material dari area dumping-nya, supaya plan dan pencapaian 0% tetap tampil
    const [row, other] =
      hauled.length > 0 ? hauled : ton.filter((x) => own.some((a) => a.materialCode === x.materialCode))
    if (plan && row && !other) {
      row.target = plan
      row.targetPerHour = plan / ((p.to.getTime() - p.from.getTime()) / 3_600_000)
    }
  }
  const production = byMaterial.filter((x) => x.actual > 0 || x.target > 0 || x.ritase > 0)
  const fr = (m: string) => {
    const rows: { liter: number; volume?: number }[] = fuelMat.filter((f) => f.materialCode === m)
    const liter = rows.reduce((a, b) => a + b.liter, 0)
    // tab: ada ritase tapi BBM truknya ikut jenis lain, jadi tidak ada rasio (bukan 0)
    if (spans && liter === 0) return null
    return fuelRatio(
      liter,
      // per fleet: cuma ritase yang punya fleet; per jenis hauling: semua ritase jenis itu
      spans
        ? (prod.find((x) => x.materialCode === m)?.volume ?? 0)
        : rows.reduce((a, b) => a + (b.volume ?? 0), 0),
    )
  }
  const tm = timeModelBy(status, rain.standby)
  // pareto kendala (jam unit): breakdown per kategori, standby/delay per alasan (antri muat/buang sudah
  // tercatat worker sebagai delay beralasan, jadi tidak dihitung lagi dari cycle)
  const constraints = pareto(
    [
      ...bd.map((b) => ({
        label: tr('Breakdown: {0}', trData(b.category)),
        key: `bd:${b.code}`,
        hours: b.hours,
      })),
      ...loss.map((s) => ({ label: trData(s.name), key: `dc:${s.reasonCode}`, hours: s.hours })),
    ],
    8,
    tr('Kendala lain'),
  )
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    /** ritase di periode yang area dumping-nya belum punya jenis hauling (0 kalau site tidak memakai klasifikasi) */
    unclassified,
    /** site memakai jenis hauling: angka seluruh site = total diangkut (external mengangkut lagi hasil internal) */
    split: classified.length > 0,
    production,
    stripRatio: stripRatio(production.map((x) => ({ kind: x.kind, volume: x.actual }))),
    stripRatioPlan: cfg.targets.strip_ratio_plan,
    fuelRatio: Object.fromEntries(production.map((x) => [x.materialCode, fr(x.materialCode)])) as Record<
      string,
      number | null
    >,
    fuelRatioTarget: cfg.targets.fuel_ratio,
    availabilityTarget: cfg.targets.availability_pct,
    timeModel: tm.overall,
    timeByClass: tm.perClass,
    rainS: Math.round(rain.rainS),
    chart: {
      daily: slots.daily,
      slots: slots.starts.map((s) => s.toISOString()),
      hours: slots.hours.map((s) => s.toISOString()),
    },
    // urutan batang (`slot`), bukan jam: hari 25 jam mengulang satu label jam
    hourly: sumTrips(trips, (t) => ({ slot: slots.indexOf(t.day, t.hour), materialCode: t.materialCode })),
    fleets,
    fleetHourly: sumTrips(
      trips.filter((t) => t.fleetId !== null),
      (t) => ({ slot: slots.daily ? t.hour : slots.indexOf(t.day, t.hour), fleetId: t.fleetId as string }),
    ),
    constraints,
    // detail kartu PA/UA/EU: unit produksi (hauler + alat muat), sama dengan angka gabungannya
    unitModels: tm.perUnit
      .filter((u) => isProduction(u.cls))
      .map((u) => ({
        unitId: u.unitId,
        cls: u.cls,
        PA: u.model.PA,
        UA: u.model.UA,
        EU: u.model.EU,
        EWH: u.model.EWH,
      })),
    fuel: {
      totalL: fuelUnits.reduce((a, u) => a + u.usedL, 0),
      units: fuelUnits.map((u) => ({ unitId: u.unitId, cls: u.cls, usedL: u.usedL })),
    },
  }
}

/**
 * Laporan per fleet: Plan dan Actual produktivitas per jam shift, Produksi, Problem productivity terbesar.
 * Kolom jam ikut shift terakhir periode; Actual jam ke-i = rata-rata jam ke-i semua shift kode itu di periode.
 */
export async function fleetHourlyReport(p: Period, schedule: ShiftSchedule = currentShiftSchedule()) {
  const all = shiftsBetween(schedule, p.from, p.to).filter((s) => s.start.getTime() >= p.from.getTime())
  const last = all.at(-1)
  const shifts = last ? all.filter((s) => s.code === last.code) : []
  const slots = last ? Math.round((last.end.getTime() - last.start.getTime()) / 3_600_000) : 0
  const [rows, plans, fleets, loss, mats] = await Promise.all([
    repo.fleetShiftSlots(p.from, p.to, shifts),
    repo.fleetPlans(),
    repo.cycleByFleet(p.from, p.to),
    repo.lossByFleet(p.from, p.to),
    repo.materials(),
  ])
  // fleet yang punya ritase di periode atau punya rencana (fleet aktif tanpa produksi tetap tampil)
  const out = plans
    .map((f) => ({ f, c: fleets.find((x) => x.fleetId === f.fleetId) }))
    .filter(({ f, c }) => c || (f.planPerHour ?? 0) > 0)
    .map(({ f, c }) => {
      const top = loss.find((l) => l.fleetId === f.fleetId)
      return {
        fleetId: f.fleetId,
        fleetName: f.fleetName,
        frontName: f.frontName,
        materialCode: c?.materialCode ?? f.materialCode,
        planPerHour: f.planPerHour,
        actual: perHourSlots(
          rows.filter((r) => r.fleetId === f.fleetId),
          shifts.map((s) => s.start),
          slots,
          p.to,
        ),
        volume: c?.volume ?? 0,
        problem: top ? tr('{0} ({1} jam)', trData(top.name), fmtNumber(top.hours, 1)) : null,
      }
    })
  return {
    shift: last ? { name: last.name, start: last.start.toISOString() } : null,
    slotLabels: last ? hourSlotLabels(last.start, slots) : [],
    materials: mats
      .map((m) => ({ code: m.code, name: m.name, fleets: out.filter((f) => f.materialCode === m.code) }))
      .filter((m) => m.fleets.length > 0),
  }
}

export async function production(p: Period) {
  const now = p.to
  // 30 hari produksi utuh (sama dengan preset 30d), bukan now - 30x24 jam yang memotong hari pertama.
  // now - 1 ms: `to` custom jatuh tepat di awal hari berikutnya, hari itu belum termasuk
  const from30 = resolvePeriod({ period: '30d' }, new Date(now.getTime() - 1)).from
  const [units, fleets, daily, fronts, sus, mats] = await Promise.all([
    repo.cyclesByUnit(p.from, p.to),
    repo.cycleByFleet(p.from, p.to),
    repo.productionDaily(from30, now),
    repo.frontProduction(p.from, p.to),
    repo.suspects(p.from, p.to),
    repo.materials(),
  ])
  const nameOf = new Map(mats.map((m) => [m.code, m.name]))
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    units: units.map((u) => ({ ...u, ritPerHour: u.workH > 0 ? u.ritase / u.workH : null })),
    fleets,
    daily: daily.map((d) => ({ ...d, materialName: nameOf.get(d.materialCode) ?? d.materialCode })),
    fronts,
    suspects: sus.map((s) => ({ ...s, dumpEndAt: s.dumpEndAt.toISOString() })),
  }
}

export async function unitCycles(unitId: string, p: Period) {
  return (await repo.cyclesForUnit(unitId, p.from, p.to)).map((c) => ({
    ...c,
    dumpEndAt: c.dumpEndAt.toISOString(),
  }))
}

export async function fuel(p: Period) {
  const cfg = await effectiveConfig()
  const [units, fleets, refuels, mats] = await Promise.all([
    repo.fuelByUnit(p.from, p.to),
    repo.fuelByFleet(p.from, p.to),
    repo.refuels(p.from, p.to),
    repo.materials(),
  ])
  const matOf = new Map(mats.map((m) => [m.code, m]))
  const threshold = cfg.rules.fuel.refuel_reconciliation_pct
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    threshold,
    units: units.map((u) => {
      const rate = u.engineH > 0 ? u.usedL / u.engineH : null
      return {
        ...u,
        rateLph: rate,
        deviationPct: rate != null && u.standardLph ? ((rate - u.standardLph) / u.standardLph) * 100 : null,
      }
    }),
    fleets: fleets.map((f) => ({
      ...f,
      materialName: matOf.get(f.materialCode)?.name ?? f.materialCode,
      materialUnit: matOf.get(f.materialCode)?.unit ?? ('BCM' as MaterialUnit),
      ratio: fuelRatio(f.liter, f.volume),
      target: cfg.targets.fuel_ratio[f.materialCode] ?? null,
    })),
    refuels: refuels.map((r) => ({
      ...r,
      ts: r.ts.toISOString(),
      flagged: r.deviationPct != null && Math.abs(r.deviationPct) > threshold,
    })),
  }
}

export async function fuelUnitHourly(unitId: string, p: Period) {
  return (await repo.fuelHourlyUnit(unitId, p.from, p.to)).map((h) => ({
    hour: h.hour.toISOString(),
    usedL: h.usedL,
    rateLph: h.engineS > 0 ? h.usedL / (h.engineS / 3600) : null,
    idleFuelL: h.idleFuelL,
  }))
}

export async function safety(p: Period) {
  const [events, ops, violations, fatigue] = await Promise.all([
    repo.overspeeds(p.from, p.to),
    repo.operatorSafety(p.from, p.to),
    repo.zoneViolations(p.from, p.to),
    repo.fatigueEvents(p.from, p.to),
  ])
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    events: events.map((e) => ({ ...e, startedAt: e.startedAt.toISOString() })),
    operators: ops
      .map((o) => ({
        ...o,
        score: safetyScore({ minor: o.minor, major: o.major, critical: o.critical }, Math.max(o.workH, 1)),
        per100h: o.workH > 0 ? ((o.minor + o.major + o.critical) * 100) / o.workH : 0,
      }))
      .sort((a, b) => (a.score ?? 100) - (b.score ?? 100)),
    violations: violations.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
    fatigue: fatigue.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
    counts: {
      minor: events.filter((e) => e.severity === 'minor').length,
      major: events.filter((e) => e.severity === 'major').length,
      critical: events.filter((e) => e.severity === 'critical').length,
    },
  }
}

export async function breakdownStats(p: Period) {
  const [stats, status, rain] = await Promise.all([
    repo.breakdownStats(p.from, p.to),
    repo.statusSecondsByUnit(p.from, p.to),
    weather.rain(p.from, p.to),
  ])
  const tm = timeModelBy(status, rain.standby)
  const prodUnits = tm.perUnit.filter((u) => isProduction(u.cls))
  const opH = prodUnits.reduce((a, u) => a + u.model.W / 3600, 0)
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    ...stats,
    mtbfH: stats.summary.count > 0 ? opH / stats.summary.count : null,
    perUnit: prodUnits
      .map((u) => ({
        unitId: u.unitId,
        cls: u.cls,
        pa: u.model.PA,
        ua: u.model.UA,
        ewhH: u.model.EWH / 3600,
        breakdownH: ((u.seconds.breakdown ?? 0) + (u.seconds.maintenance ?? 0)) / 3600,
      }))
      .sort((a, b) => (a.pa ?? 1) - (b.pa ?? 1)),
  }
}

/** P2H & kesiapan kerja tiap operator di tiap shift periode (crew terjadwal ikut kode shift). */
export function p2h(p: Period) {
  return p2hByShifts(targetShifts(p).map((s) => ({ ...s, crew: crewOfShift(s.shiftCode) })))
}

/** Rincian P2H + form bugar satu sesi (klik baris "P2H per operator"). */
export async function p2hSessionDetail(sessionId: number) {
  const raw = await repo.p2hSession(sessionId)
  if (!raw) throw Errors.notFound(tr('Sesi P2H'))
  return buildP2hSessionDetail(raw)
}

/** Tim safety menandai overspeed: event, alert, dan jejak aktivitas tersimpan bareng atau tidak sama sekali (#44). */
export async function updateOverspeed(
  id: number,
  b: { status: 'acknowledged' | 'coached' | 'closed'; notes?: string },
  userId: string,
  at: Date,
) {
  const alert = await db().begin(async (tx) => {
    const row = await repo.updateOverspeed(tx, id, { status: b.status, notes: b.notes ?? null, userId, at })
    if (!row) throw Errors.notFound(tr('Kejadian overspeed'))
    if (b.status === 'acknowledged') return null
    const note = b.notes ?? (b.status === 'coached' ? 'Sudah dibina' : null)
    return repo.resolveOverspeedAlert(tx, id, { note, userId, at })
  })
  if (alert) await publishUi({ type: 'alert_updated', data: { id: alert.id, status: 'resolved' } as never })
}

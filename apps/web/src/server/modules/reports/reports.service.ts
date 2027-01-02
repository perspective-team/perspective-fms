import 'server-only'
import { haulPlans } from '@fms/db'
import {
  computeTimeModel,
  crewOfShift,
  currentShiftSchedule,
  fmtNumber,
  fuelRatio,
  haulWeights,
  hourSlotLabels,
  type PlanMetric,
  type PlanSlot,
  pareto,
  perHourSlots,
  planFuelRatio,
  planIn,
  planSlots,
  productionDayIn,
  type ShiftSchedule,
  type StatusSeconds,
  safetyScore,
  shiftAtIn,
  shiftByDate,
  shiftsBetween,
  stripRatio,
  sumStatusSeconds,
} from '@fms/domain'
import {
  HAUL_GROUPS,
  HAULER_CLASSES,
  isHauler,
  ishomaWindowMinutes,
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
  rows: readonly { unitId: string; cls: string; status: keyof StatusSeconds; seconds: number }[],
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

export const HAUL_VIEWS = [...HAUL_GROUPS, 'all'] as const
export type HaulView = (typeof HAUL_VIEWS)[number]

/** Batas akhir plan "penuh": hari produksi (atau shift) yang sedang berjalan dihitung sampai selesai. */
function planEnd(p: Period, schedule: ShiftSchedule): Date {
  if (p.preset === 'custom') return p.to
  const cur = shiftAtIn(schedule, p.preset === 'shift' ? p.from : new Date(p.to.getTime() - 1))
  return p.preset === 'shift' ? cur.end : productionDayIn(schedule, cur.shiftDate).end
}

/**
 * Laporan hauling internal/eksternal (docs/03-domain-mining.md bagian 11). null = site tanpa kelompok, Ringkasan
 * tetap seperti biasa. Produksi ikut kelompok fleet ritasenya; waktu unit dan BBM truk dibagi `haulWeights`.
 */
async function haulContext(p: Period, view: HaulView, schedule: ShiftSchedule = currentShiftSchedule()) {
  const [units, fleetGroups] = await Promise.all([repo.haulUnits(), repo.fleetGroups()])
  if (!units.some((u) => u.group) && !fleetGroups.some((f) => f.group)) return null
  const [trips, plans] = await Promise.all([repo.haulTrips(p.from, p.to), haulPlans(db())])
  const haulers = units.filter((u) => isHauler(u.cls))
  const groups = HAUL_GROUPS.filter((g) => view === 'all' || view === g).map((group) => ({
    group,
    trips: trips.filter((t) => t.group === group),
    plans: plans.filter((x) => x.group === group),
    weights: haulWeights(group, trips, haulers),
  }))
  const end = planEnd(p, schedule)
  return {
    view,
    groups,
    groupOfFleet: new Map(fleetGroups.map((f) => [f.fleetId, f.group])),
    fleetIds: new Set(fleetGroups.filter((f) => f.group === view).map((f) => f.fleetId)),
    /** null = semua unit (tab Semua), angka site apa adanya */
    weights: view === 'all' ? null : (groups[0]?.weights ?? new Map<string, number>()),
    slots: planSlots(schedule, p.from, end, ishomaWindowMinutes(loadSiteConfig())),
    end,
  }
}
type HaulContext = NonNullable<Awaited<ReturnType<typeof haulContext>>>

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
/** Jumlah plan beberapa kelompok; satu saja belum diisi = null (bukan angka setengah). */
const sumPlans = (xs: readonly (number | null)[]) =>
  xs.length === 0 || xs.some((x) => x === null) ? null : sum(xs as number[])

function haulReport(
  p: Period,
  h: HaulContext,
  d: {
    status: readonly { unitId: string; cls: string; status: string; seconds: number }[]
    fuel: readonly { unitId: string; cls: string; usedL: number }[]
    hourly: readonly { hour: Date; volume: number }[]
  },
) {
  const periodS = Math.max(1, (p.to.getTime() - p.from.getTime()) / 1000)
  const status = d.status.filter((r) => isHauler(r.cls))
  const groups = h.groups.map((g) => {
    const seconds = (...want: string[]) =>
      sum(
        status.filter((r) => want.includes(r.status)).map((r) => r.seconds * (g.weights.get(r.unitId) ?? 0)),
      )
    const plan = (m: PlanMetric) => ({
      now: planIn(g.plans, m, h.slots, p.from, p.to),
      full: planIn(g.plans, m, h.slots, p.from, h.end),
    })
    const tonKm = sum(g.trips.map((t) => t.tonKm))
    const liter = sum(
      d.fuel.filter((f) => isHauler(f.cls)).map((f) => f.usedL * (g.weights.get(f.unitId) ?? 0)),
    )
    return {
      group: g.group,
      ritase: sum(g.trips.map((t) => t.ritase)),
      production: { actual: sum(g.trips.map((t) => t.ton)), plan: plan('productionTon') },
      fuel: { actual: liter, plan: plan('fuelL') },
      ewh: { actual: seconds('operating') / 3600, plan: plan('ewhH') },
      tonKm,
      fuelRatio: { actual: fuelRatio(liter, tonKm), plan: planFuelRatio(g.plans, h.slots, p.from, h.end) },
      // rata-rata jumlah truk per status selama periode (jam unit / panjang periode)
      units: {
        running: seconds('operating', 'delay') / periodS,
        breakdown: seconds('breakdown', 'maintenance') / periodS,
        standby: seconds('standby') / periodS,
      },
    }
  })
  // titik grafik: per jam untuk rentang sampai satu hari produksi, selain itu per hari produksi
  const daily = h.end.getTime() - p.from.getTime() > 26 * 3_600_000
  const hourOf = (t: number) => Math.floor(t / 3_600_000)
  const volume = new Map<number, number>()
  for (const r of d.hourly)
    volume.set(hourOf(r.hour.getTime()), (volume.get(hourOf(r.hour.getTime())) ?? 0) + r.volume)
  const points = new Map<string, { t: string; plan: number | null; actual: number | null }>()
  for (const s of h.slots) {
    if (s.end <= p.from || s.start >= h.end) continue
    const key = daily ? s.date : s.start.toISOString()
    const cur = points.get(key) ?? { t: s.start.toISOString(), plan: 0, actual: null }
    const plan = sumPlans(h.groups.map((g) => planIn(g.plans, 'productionTon', [s], p.from, h.end)))
    cur.plan = cur.plan === null || plan === null ? null : cur.plan + plan
    if (s.start < p.to) cur.actual = (cur.actual ?? 0) + (volume.get(hourOf(s.start.getTime())) ?? 0)
    points.set(key, cur)
  }
  return { view: h.view, daily, groups, points: [...points.values()] }
}

/** Site ini membagi hauling internal/eksternal (ada unit atau fleet yang punya kelompok). */
export async function hasHaulGroups(): Promise<boolean> {
  const [units, fleets] = await Promise.all([repo.haulUnits(), repo.fleetGroups()])
  return units.some((u) => u.group) || fleets.some((f) => f.group)
}

export async function overview(p: Period, view: HaulView = 'all') {
  const cfg = loadSiteConfig()
  const haul = await haulContext(p, view)
  const group = haul && haul.view !== 'all' ? haul.view : null
  const weights = haul?.weights ?? null
  /** bagian unit ini di tab yang dibuka (1 kalau tanpa kelompok) */
  const shareOf = (unitId: string) => (weights ? (weights.get(unitId) ?? 0) : 1)
  const [prod, tgt, hourly, allFleets, allStatus, loss, bd, fuelFleet, mats, allFuel, allFleetHourly, rain] =
    await Promise.all([
      repo.productionByMaterial(p.from, p.to, group),
      repo.shiftTargets(targetShifts(p)),
      repo.productionHourly(p.from, p.to, group),
      repo.cycleByFleet(p.from, p.to),
      repo.statusSecondsByUnit(p.from, p.to),
      repo.lossByReason(p.from, p.to, weights),
      repo.breakdownHoursByCategory(p.from, p.to, weights),
      repo.fuelByFleet(p.from, p.to),
      repo.materials(),
      repo.fuelByUnit(p.from, p.to),
      repo.ritaseHourlyByFleet(p.from, p.to),
      weather.rain(p.from, p.to),
    ])
  const inView = <T extends { fleetId: string }>(rows: T[]) =>
    group && haul ? rows.filter((r) => haul.fleetIds.has(r.fleetId)) : rows
  const fleets = inView([...allFleets])
  const fleetHourly = inView([...allFleetHourly])
  const status = allStatus
    .map((r) => ({ ...r, seconds: r.seconds * shareOf(r.unitId) }))
    .filter((r) => r.seconds > 0)
  const fuelUnits = allFuel
    .map((u) => ({ ...u, usedL: u.usedL * shareOf(u.unitId) }))
    .filter((u) => !weights || u.usedL > 0)
  // material yang punya aktual, target, atau ritase di periode (aktif maupun nonaktif), urut sort lalu kode
  const production = mats
    .map((m) => {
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
    .filter((x) => x.actual > 0 || x.target > 0 || x.ritase > 0)
  const fr = (m: string) => {
    const rows = fuelFleet.filter((f) => f.materialCode === m)
    return fuelRatio(
      rows.reduce((a, b) => a + b.liter, 0),
      rows.reduce((a, b) => a + b.volume, 0),
    )
  }
  const tm = timeModelBy(
    status,
    rain.standby.map((r) => ({ ...r, seconds: r.seconds * shareOf(r.unitId) })),
  )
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
    haul: haul ? haulReport(p, haul, { status: allStatus, fuel: allFuel, hourly }) : null,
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
    hourly: hourly.map((h) => ({
      hour: h.hour.toISOString(),
      materialCode: h.materialCode,
      volume: h.volume,
      ritase: h.ritase,
    })),
    fleets,
    fleetHourly: fleetHourly.map((h) => ({
      hour: h.hour.toISOString(),
      fleetId: h.fleetId,
      ritase: h.ritase,
    })),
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
export async function fleetHourlyReport(
  p: Period,
  schedule: ShiftSchedule = currentShiftSchedule(),
  view: HaulView = 'all',
) {
  const haul = await haulContext(p, view, schedule)
  const all = shiftsBetween(schedule, p.from, p.to).filter((s) => s.start.getTime() >= p.from.getTime())
  const last = all.at(-1)
  const shifts = last ? all.filter((s) => s.code === last.code) : []
  const slots = last ? Math.round((last.end.getTime() - last.start.getTime()) / 3_600_000) : 0
  const [rows, allPlans, fleets, loss, mats] = await Promise.all([
    repo.fleetShiftSlots(p.from, p.to, shifts),
    repo.fleetPlans(),
    repo.cycleByFleet(p.from, p.to),
    repo.lossByFleet(p.from, p.to),
    repo.materials(),
  ])
  const plans = haul ? haulFleetPlans(haul, [...allPlans], p) : [...allPlans]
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

/**
 * Plan per jam tiap fleet dari plan Excel: plan kelompok per jam kerja dibagi ke fleet aktifnya menurut kapasitas
 * kalibrasi, jadi jumlah semua fleet = plan klien. Bulan tanpa plan = null.
 */
function haulFleetPlans(
  h: HaulContext,
  rows: Awaited<ReturnType<typeof repo.fleetPlans>>[number][],
  p: Period,
) {
  const grouped = h.groups.flatMap((g) => {
    const list = rows.filter((f) => h.groupOfFleet.get(f.fleetId) === g.group)
    const capacity = sum(list.map((f) => (f.isActive ? (f.planPerHour ?? 0) : 0)))
    const hours = h.slots.filter((s) => s.share > 0).length
    const total = planIn(g.plans, 'productionTon', h.slots, h.slots[0]?.start ?? p.from, h.end)
    return list.map((f) => ({
      ...f,
      planPerHour:
        total === null || hours === 0 || capacity === 0 || !f.isActive
          ? null
          : ((total / hours) * (f.planPerHour ?? 0)) / capacity,
    }))
  })
  if (h.view !== 'all') return grouped
  // fleet tanpa kelompok tetap tampil di Semua, supaya jumlahnya = produksi
  return [
    ...grouped,
    ...rows.filter((f) => !h.groupOfFleet.get(f.fleetId)).map((f) => ({ ...f, planPerHour: null })),
  ]
}

/** Plan produksi per hari produksi (jumlah kelompok yang dibuka) di `[from, to)`, hari berjalan dihitung penuh. */
function dailyPlans(h: HaulContext, from: Date, to: Date): Map<string, number | null> {
  const schedule = currentShiftSchedule()
  const end = productionDayIn(schedule, shiftAtIn(schedule, new Date(to.getTime() - 1)).shiftDate).end
  const out = new Map<string, number | null>()
  const byDay = new Map<string, PlanSlot[]>()
  for (const x of planSlots(schedule, from, end, ishomaWindowMinutes(loadSiteConfig())))
    byDay.set(x.date, [...(byDay.get(x.date) ?? []), x])
  for (const [day, list] of byDay)
    out.set(day, sumPlans(h.groups.map((g) => planIn(g.plans, 'productionTon', list, from, end))))
  return out
}

export async function production(p: Period, view: HaulView = 'all') {
  const haul = await haulContext(p, view)
  const group = haul && haul.view !== 'all' ? haul.view : null
  const now = p.to
  // 30 hari produksi utuh (sama dengan preset 30d), bukan now - 30x24 jam yang memotong hari pertama.
  // now - 1 ms: `to` custom jatuh tepat di awal hari berikutnya, hari itu belum termasuk
  const from30 = resolvePeriod({ period: '30d' }, new Date(now.getTime() - 1)).from
  const [units, fleets, daily, fronts, sus, mats] = await Promise.all([
    repo.cyclesByUnit(p.from, p.to, group),
    repo.cycleByFleet(p.from, p.to),
    repo.productionDaily(from30, now, group),
    repo.frontProduction(p.from, p.to, group),
    repo.suspects(p.from, p.to, group),
    repo.materials(),
  ])
  const nameOf = new Map(mats.map((m) => [m.code, m.name]))
  const plans = haul ? dailyPlans(haul, from30, now) : null
  const oneMaterial = new Set(daily.map((d) => d.materialCode)).size === 1
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    haul: haul ? { view: haul.view } : null,
    units: units.map((u) => {
      const workH = u.workH * (haul?.weights ? (haul.weights.get(u.unitId) ?? 0) : 1)
      return { ...u, workH, ritPerHour: workH > 0 ? u.ritase / workH : null }
    }),
    fleets: group ? fleets.filter((f) => haul?.fleetIds.has(f.fleetId)) : fleets,
    daily: daily.map((d) => ({
      ...d,
      // plan Excel per kelompok, bukan per material: cuma dipasang kalau site mengangkut satu material
      target: haul ? (oneMaterial ? (plans?.get(d.day) ?? null) : null) : d.target,
      materialName: nameOf.get(d.materialCode) ?? d.materialCode,
    })),
    fronts,
    suspects: sus.map((s) => ({ ...s, dumpEndAt: s.dumpEndAt.toISOString() })),
  }
}

export async function unitCycles(unitId: string, p: Period, view: HaulView = 'all') {
  const haul = await haulContext(p, view)
  const group = haul && haul.view !== 'all' ? haul.view : null
  return (await repo.cyclesForUnit(unitId, p.from, p.to, group)).map((c) => ({
    ...c,
    dumpEndAt: c.dumpEndAt.toISOString(),
  }))
}

/** Ton km + BBM truk per fleet: BBM tiap truk dibagi menurut jarak angkutnya di tiap fleet. */
function fuelPerFleet(
  h: HaulContext,
  trips: Awaited<ReturnType<typeof repo.fleetTrips>>,
  used: ReadonlyMap<string, number>,
) {
  const dist = (t: { distanceM: number }) => Math.max(1, t.distanceM)
  const total = new Map<string, number>()
  for (const t of trips) total.set(t.unitId, (total.get(t.unitId) ?? 0) + dist(t))
  const out = new Map<string, { liter: number; tonKm: number }>()
  for (const t of trips) {
    const g = t.fleetId ? h.groupOfFleet.get(t.fleetId) : null
    if (!t.fleetId || !g || (h.view !== 'all' && g !== h.view)) continue
    const cur = out.get(t.fleetId) ?? { liter: 0, tonKm: 0 }
    cur.liter += ((used.get(t.unitId) ?? 0) * dist(t)) / (total.get(t.unitId) as number)
    cur.tonKm += t.tonKm
    out.set(t.fleetId, cur)
  }
  return out
}

export async function fuel(p: Period, view: HaulView = 'all') {
  const haul = await haulContext(p, view)
  const cfg = await effectiveConfig()
  const [allUnits, allFleets, allRefuels, mats, fleetTrips] = await Promise.all([
    repo.fuelByUnit(p.from, p.to),
    repo.fuelByFleet(p.from, p.to),
    repo.refuels(p.from, p.to),
    repo.materials(),
    haul ? repo.fleetTrips(p.from, p.to) : null,
  ])
  const weights = haul?.weights ?? null
  // truk yang mengangkut dua kelompok: liter dan jamnya dibagi menurut jarak angkut, rate L/jam tidak berubah
  const units = [...allUnits].flatMap((u) => {
    const w = weights ? (weights.get(u.unitId) ?? 0) : 1
    if (w === 0) return []
    return [
      {
        ...u,
        inL: u.inL * w,
        outL: u.outL * w,
        usedL: u.usedL * w,
        engineH: u.engineH * w,
        idleH: u.idleH * w,
        idleFuelL: u.idleFuelL * w,
      },
    ]
  })
  // satu isi BBM tidak bisa dibagi: ikut kelompok yang paling banyak diangkut truknya
  const refuels = [...allRefuels].filter((r) => !weights || (weights.get(r.unitId) ?? 0) >= 0.5)
  const perFleet =
    haul && fleetTrips
      ? fuelPerFleet(haul, fleetTrips, new Map(allUnits.map((u) => [u.unitId, u.usedL])))
      : null
  const fleets = [...allFleets].filter((f) => !perFleet || perFleet.has(f.fleetId))
  const matOf = new Map(mats.map((m) => [m.code, m]))
  /** site dengan kelompok hauling: liter per ton km vs plan Excel, selain itu liter per ton/BCM vs site.json */
  const fleetRatio = (f: (typeof allFleets)[number]) => {
    const h = perFleet?.get(f.fleetId)
    if (!haul || !h)
      return {
        liter: f.liter,
        tonKm: null,
        ratio: fuelRatio(f.liter, f.volume),
        target: cfg.targets.fuel_ratio[f.materialCode] ?? null,
      }
    const g = haul.groups.find((x) => x.group === haul.groupOfFleet.get(f.fleetId))
    return {
      ...h,
      ratio: fuelRatio(h.liter, h.tonKm),
      target: g ? planFuelRatio(g.plans, haul.slots, p.from, haul.end) : null,
    }
  }
  const threshold = cfg.rules.fuel.refuel_reconciliation_pct
  return {
    period: { label: p.label, from: p.from.toISOString(), to: p.to.toISOString(), preset: p.preset },
    threshold,
    haul:
      haul && fleetTrips
        ? { view: haul.view, groups: haulReport(p, haul, { status: [], fuel: allUnits, hourly: [] }).groups }
        : null,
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
      ...fleetRatio(f),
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

/** `limit` = baris terbaru per daftar. Kosong = batas layar (500/100/200), export memakai yang lebih besar. */
export async function safety(p: Period, limit?: number) {
  const [events, ops, violations, fatigue] = await Promise.all([
    repo.overspeeds(p.from, p.to, undefined, limit),
    repo.operatorSafety(p.from, p.to),
    repo.zoneViolations(p.from, p.to, limit),
    repo.fatigueEvents(p.from, p.to, undefined, limit),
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

export async function breakdownStats(p: Period, view: HaulView = 'all') {
  const weights = (await haulContext(p, view))?.weights ?? null
  // satu kejadian breakdown tidak bisa dibagi: ikut kelompok yang paling banyak diangkut truknya
  const main = weights ? [...weights].filter(([, w]) => w >= 0.5).map(([id]) => id) : null
  const [stats, allStatus, rain] = await Promise.all([
    repo.breakdownStats(p.from, p.to, main),
    repo.statusSecondsByUnit(p.from, p.to),
    weather.rain(p.from, p.to),
  ])
  const share = <T extends { unitId: string; seconds: number }>(rows: readonly T[]) =>
    rows
      .map((r) => ({ ...r, seconds: r.seconds * (weights ? (weights.get(r.unitId) ?? 0) : 1) }))
      .filter((r) => r.seconds > 0)
  const tm = timeModelBy(share(allStatus), share(rain.standby))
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

/** Jam Delay dan Standby per unit per alasan. Tab kelompok hauling membagi jam unit seperti tabel lain. */
export async function idleByReason(p: Period, view: HaulView = 'all') {
  const [haul, rows] = await Promise.all([haulContext(p, view), repo.idleByReason(p.from, p.to)])
  const weights = haul?.weights
  return rows
    .map(({ seconds, ...r }) => ({
      ...r,
      hours: (seconds * (weights ? (weights.get(r.unitId) ?? 0) : 1)) / 3600,
    }))
    .filter((r) => r.hours > 0)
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

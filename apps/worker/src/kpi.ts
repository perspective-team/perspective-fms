/** KPI shift berjalan + angka live per fleet (match factor, antri). Dihitung tiap 10 detik. */
import { type Db, ensureShiftTargets, rainTime } from '@fms/db'
import {
  computeTimeModel,
  effectiveWorkingHours,
  fleetFigures,
  fuelRatio,
  isOutOfService,
  prodPerWorkHour,
  type StatusSeconds,
  shiftAt,
  shiftTargetsToEnsure,
  splitWorkingTrucks,
  startOfSiteDay,
  unitLabel,
} from '@fms/domain'
import {
  type FleetLive,
  HAULER_CLASSES,
  isHauler,
  type KpiShift,
  LOADER_CLASSES,
  type UnitStatus,
} from '@fms/shared'
import { type Ctx, payloadFor } from './context'
import type { Processor } from './processor'

const PRODUCTION_CLASSES: string[] = [...HAULER_CLASSES, ...LOADER_CLASSES]

// seed cuma mengisi target sampai besok; shift baru diisi dari target efektif (site.json + Pengaturan)
let targetShift = ''

/** material/target berubah: tick berikutnya mengisi ulang target shift berjalan */
export function resetTargetShift() {
  targetShift = ''
}

export async function computeKpi(sql: Db, ctx: Ctx, proc: Processor, now: number): Promise<KpiShift> {
  const shift = shiftAt(new Date(now))
  const nowD = new Date(now)
  const key = `${shift.shiftDate}-${shift.code}`
  if (key !== targetShift) {
    // cuma material aktif yang masih ada: target material nonaktif/terhapus tidak dibuat lagi
    await ensureShiftTargets(
      sql,
      shift.shiftDate,
      shift.code,
      shiftTargetsToEnsure(ctx.cfg.targets.per_shift, [...ctx.materials.values()]),
    )
    targetShift = key
  }
  const [prod, targets, tm, fuel, ovs, alerts, fleetCycles, rain] = await Promise.all([
    sql<{ materialCode: string; n: number; volume: number }[]>`
      SELECT material_code, count(*)::int AS n, coalesce(sum(payload), 0) AS volume FROM cycle
      WHERE shift_date = ${shift.shiftDate} AND shift_code = ${shift.code} AND status <> 'suspect'
      GROUP BY material_code`,
    sql<{ materialCode: string; target: number }[]>`
      SELECT material_code, target FROM shift_target WHERE shift_date = ${shift.shiftDate} AND shift_code = ${shift.code}`,
    sql<{ status: UnitStatus; seconds: number }[]>`
      SELECT l.status, sum(EXTRACT(EPOCH FROM (LEAST(coalesce(l.ended_at, ${nowD}::timestamptz), ${nowD}::timestamptz)
                                              - GREATEST(l.started_at, ${shift.start}::timestamptz))))::float8 AS seconds
      FROM unit_state_log l JOIN unit u ON u.id = l.unit_id
      WHERE u.class = ANY(${PRODUCTION_CLASSES}::text[])
        AND l.started_at < ${nowD}::timestamptz AND (l.ended_at IS NULL OR l.ended_at > ${shift.start}::timestamptz)
      GROUP BY l.status`,
    // shortcut: BBM ikut fleet unit SEKARANG (truk yang pindah tengah shift membawa seluruh BBM shift-nya ke material baru),
    // upgrade ke atribusi per jam dari fleet_assignment kalau angka BBM per material harus presisi.
    // shortcut: bucket fuel_hourly per jam UTC penuh, masuk shift tempat hour_start-nya jatuh; batas shift :15/:30/:45
    // bisa menggeser maks 1 jam BBM ke shift sebelah, upgrade ke prorata menit kalau dibutuhkan.
    sql<{ materialCode: string; liter: number }[]>`
      WITH unit_mat AS (
        SELECT fa.unit_id, f.material_code FROM fleet_assignment fa JOIN fleet f ON f.id = fa.fleet_id WHERE fa.ended_at IS NULL
        UNION SELECT f.loader_unit_id, f.material_code FROM fleet f WHERE f.is_active AND f.loader_unit_id IS NOT NULL
      )
      SELECT um.material_code, coalesce(sum(fh.fuel_used_l), 0) AS liter
      FROM fuel_hourly fh JOIN unit_mat um ON um.unit_id = fh.unit_id
      WHERE fh.hour_start >= ${shift.start}::timestamptz AND fh.hour_start < ${shift.end}::timestamptz
      GROUP BY um.material_code`,
    sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM overspeed_event WHERE started_at >= ${startOfSiteDay(nowD)}::timestamptz`,
    sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM alert WHERE status IN ('open', 'acknowledged', 'in_progress')`,
    sql<
      {
        fleetId: string
        n: number
        volume: number
        loadS: number | null
        ctS: number | null
        queueS: number | null
        closed: number
      }[]
    >`
      SELECT fleet_id, count(*)::int AS n, coalesce(sum(payload), 0) AS volume,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY load_s) AS load_s,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY total_s - coalesce(queue_load_s, 0)) FILTER (WHERE total_s IS NOT NULL) AS ct_s,
             avg(queue_load_s) FILTER (WHERE total_s IS NOT NULL) AS queue_s,
             count(total_s)::int AS closed
      FROM cycle WHERE shift_date = ${shift.shiftDate} AND shift_code = ${shift.code} AND status <> 'suspect'
        AND fleet_id IS NOT NULL
      GROUP BY fleet_id`,
    rainTime(sql, shift.start, nowD),
  ])

  const production: KpiShift['production'] = {}
  for (const m of ctx.materials.values()) {
    const p = prod.find((x) => x.materialCode === m.code)
    production[m.code] = {
      actual: Math.round(p?.volume ?? 0),
      target: targets.find((t) => t.materialCode === m.code)?.target ?? 0,
      unit: unitLabel(m.unit),
      label: m.name,
      kind: m.kind,
      sort: m.sort,
      color: m.color,
      active: m.isActive,
    }
  }
  const secs: StatusSeconds = {}
  for (const r of tm) secs[r.status] = r.seconds
  // standby unit produksi di jam hujan tidak menurunkan UA (03-domain bagian 3)
  const rainStandby = rain.standby
    .filter((r) => PRODUCTION_CLASSES.includes(r.cls))
    .reduce((a, r) => a + r.seconds, 0)
  const model = computeTimeModel(secs, rainStandby)

  const units = { operating: 0, delay: 0, standby: 0, breakdown: 0, maintenance: 0, offline: 0 }
  const trucksByFleet = new Map<string, string[]>()
  for (const u of proc.units.values()) {
    units[u.status] = (units[u.status] ?? 0) + 1
    const info = ctx.units.get(u.id)
    if (isHauler(info?.cls) && info?.fleetId) {
      const list = trucksByFleet.get(info.fleetId) ?? []
      list.push(u.id)
      trucksByFleet.set(info.fleetId, list)
    }
  }

  const fleets: FleetLive[] = []
  // produktivitas per jam kerja tanpa hujan (jam shift berjalan dikurangi jam hujan)
  const workH = effectiveWorkingHours((now - shift.start.getTime()) / 1000, rain.rainS)
  for (const f of ctx.fleets.values()) {
    const c = fleetCycles.find((x) => x.fleetId === f.id)
    const trucks = (trucksByFleet.get(f.id) ?? []).sort()
    // truk breakdown/maintenance tetap tercantum di fleet, tapi tidak dihitung di MF/antri
    const { working, out } = splitWorkingTrucks(trucks, (id) => proc.units.get(id)?.status)
    const cal = f.calibration
    const enough = (c?.closed ?? 0) >= 3
    const loadMin = enough && c?.loadS ? c.loadS / 60 : cal.load_min
    const cycleMinNoQueue = enough && c?.ctS ? c.ctS / 60 : cal.cycle_time_min_no_queue
    const info = trucks[0] ? ctx.units.get(trucks[0]) : undefined
    const payload = payloadFor(ctx, info?.modelId ?? f.calibration.truck_model, f.materialCode)
    // alat muat breakdown/maintenance: fleet tidak memuat, MF 0 (sama dengan papan Dispatch dan saran)
    const loaderUp = !f.loaderUnitId || !isOutOfService(proc.units.get(f.loaderUnitId)?.status)
    const fig = fleetFigures({
      trucks: f.isActive && loaderUp ? working.length : 0,
      loadMin,
      cycleMinNoQueue,
      payload,
    })
    fleets.push({
      id: f.id,
      name: f.name,
      loaderId: f.loaderUnitId,
      material: f.materialCode,
      active: f.isActive,
      trucks,
      outTrucks: out,
      loadMin: Math.round(loadMin * 100) / 100,
      cycleMinNoQueue: Math.round(cycleMinNoQueue * 100) / 100,
      mf: Math.round(fig.mf * 100) / 100,
      queueMin:
        c?.queueS != null ? Math.round((c.queueS / 60) * 10) / 10 : Math.round(fig.queueMin * 10) / 10,
      hangMin: Math.round(fig.hangMin * 10) / 10,
      ritase: c?.n ?? 0,
      volume: Math.round(c?.volume ?? 0),
      prodPerHour: Math.round(prodPerWorkHour(c?.volume ?? 0, workH)),
    })
  }

  const fuelRatioOut: KpiShift['fuelRatio'] = {}
  let fuelUsed = 0
  for (const m of ctx.materials.values()) {
    const liter = fuel.find((x) => x.materialCode === m.code)?.liter ?? 0
    fuelUsed += liter
    fuelRatioOut[m.code] = fuelRatio(liter, production[m.code]?.actual ?? 0)
  }

  return {
    shiftDate: shift.shiftDate,
    shiftCode: shift.code,
    shiftName: shift.name,
    start: shift.start.toISOString(),
    end: shift.end.toISOString(),
    production,
    ritase: prod.reduce((a, b) => a + b.n, 0),
    units,
    pa: model.PA,
    ma: model.MA,
    ua: model.UA,
    eu: model.EU,
    fuelRatio: fuelRatioOut,
    fuelUsedL: Math.round(fuelUsed),
    overspeedToday: ovs[0]?.n ?? 0,
    openAlerts: alerts[0]?.n ?? 0,
    fleets,
    updatedAt: new Date(now).toISOString(),
  }
}

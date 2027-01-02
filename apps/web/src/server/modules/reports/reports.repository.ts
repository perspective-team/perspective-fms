import 'server-only'
import { loadMaterials, stateSeconds } from '@fms/db'
import type { StatusSeconds } from '@fms/domain'
import type { HaulGroup, ShiftCode } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { db, type Tx } from '../../db'
import type { RawP2hSession } from './p2h-report'

/**
 * Satu sumber query untuk Ringkasan, halaman analitik, dan Laporan/Export. Semua di [from, to).
 * Detik per status selalu lewat `stateSeconds` (ringkasan harian + interval mentah hari berjalan).
 */

/** Siklus lebih lama dari batas ritase site (truk parkir di tengah siklus) tidak ikut rata-rata cycle time. */
const maxCycleS = () => loadSiteConfig().rules.ritase.max_cycle_min * 60

/** Ritase kelompok hauling ini saja: kelompok fleet-nya, tanpa fleet = kelompok unitnya. null = semua. */
const inGroup = (g: HaulGroup | null, table = 'cycle') =>
  g
    ? db()`AND coalesce((SELECT haul_group FROM fleet WHERE id = ${db()(`${table}.fleet_id`)}),
                        (SELECT haul_group FROM unit WHERE id = ${db()(`${table}.unit_id`)})) = ${g}`
    : db()``

/** Bagian waktu tiap unit yang dihitung (`haulWeights`), jadi tabel `w(unit_id, share)`. */
const weightRows = (w: ReadonlyMap<string, number>) =>
  db()`unnest(${[...w.keys()]}::text[], ${[...w.values()]}::float8[]) AS w(unit_id, share)`

/** Unit + kelompok hauling sekarang: fleet yang sedang ditugaskan, kalau tidak ada kelompok di master unit. */
export async function haulUnits() {
  return db()<{ unitId: string; cls: string; group: HaulGroup | null }[]>`
    SELECT u.id AS unit_id, u.class AS cls, coalesce(f.haul_group, u.haul_group) AS "group"
    FROM unit u
    LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    LEFT JOIN fleet f ON f.id = fa.fleet_id`
}

/** Ritase, ton, jarak angkut, dan ton km per truk per kelompok. */
export async function haulTrips(from: Date, to: Date) {
  return db()<
    {
      unitId: string
      group: HaulGroup | null
      ritase: number
      ton: number
      distanceM: number
      tonKm: number
    }[]
  >`
    SELECT c.unit_id, coalesce(f.haul_group, u.haul_group) AS "group", count(*)::int AS ritase,
           sum(c.payload)::float8 AS ton, coalesce(sum(c.distance_loaded_m), 0)::float8 AS distance_m,
           coalesce(sum(c.payload * c.distance_loaded_m) / 1000, 0)::float8 AS ton_km
    FROM cycle c JOIN unit u ON u.id = c.unit_id LEFT JOIN fleet f ON f.id = c.fleet_id
    WHERE c.dump_end_at >= ${from} AND c.dump_end_at < ${to} AND c.status <> 'suspect'
    GROUP BY 1, 2`
}

/** Ton km dan jarak angkut per truk per fleet: dasar pembagian BBM truk ke fleet tempat dia mengangkut. */
export async function fleetTrips(from: Date, to: Date) {
  return db()<{ unitId: string; fleetId: string | null; distanceM: number; tonKm: number }[]>`
    SELECT unit_id, fleet_id, coalesce(sum(distance_loaded_m), 0)::float8 AS distance_m,
           coalesce(sum(payload * distance_loaded_m) / 1000, 0)::float8 AS ton_km
    FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
    GROUP BY 1, 2`
}

export async function fleetGroups() {
  return db()<{ fleetId: string; group: HaulGroup | null }[]>`
    SELECT id AS fleet_id, haul_group AS "group" FROM fleet`
}

export async function productionByMaterial(from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<{ materialCode: string; ritase: number; volume: number }[]>`
    SELECT material_code, count(*)::int AS ritase, coalesce(sum(payload), 0) AS volume
    FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' ${inGroup(group)}
    GROUP BY material_code ORDER BY material_code`
}

/**
 * Baris target per shift per material untuk daftar shift (dari `targetShifts`, jam mulai shift mengikuti
 * jadwal). Service yang menjumlah (total dan target per jam).
 */
export async function shiftTargets(shifts: { shiftDate: string; shiftCode: ShiftCode }[]) {
  if (shifts.length === 0) return []
  const dates = shifts.map((s) => s.shiftDate)
  const codes = shifts.map((s) => s.shiftCode)
  return db()<{ shiftDate: string; shiftCode: ShiftCode; materialCode: string; target: number }[]>`
    SELECT t.shift_date::text AS shift_date, t.shift_code, t.material_code, t.target FROM shift_target t
    JOIN unnest(${dates}::date[], ${codes}::text[]) AS s(shift_date, shift_code) USING (shift_date, shift_code)
    ORDER BY t.shift_date, t.shift_code, t.material_code`
}

export const materials = () => loadMaterials(db())

export async function productionHourly(from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<{ hour: Date; materialCode: string; volume: number; ritase: number }[]>`
    SELECT date_trunc('hour', dump_end_at) AS hour, material_code, sum(payload) AS volume, count(*)::int AS ritase
    FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' ${inGroup(group)}
    GROUP BY 1, 2 ORDER BY 1`
}

export async function productionDaily(from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<{ day: string; materialCode: string; volume: number; ritase: number; target: number | null }[]>`
    WITH p AS (
      SELECT shift_date AS day, material_code, sum(payload) AS volume, count(*)::int AS ritase
      FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
        ${inGroup(group)} GROUP BY 1, 2
    ), t AS (SELECT shift_date AS day, material_code, sum(target) AS target FROM shift_target GROUP BY 1, 2)
    SELECT p.day::text AS day, p.material_code, p.volume, p.ritase, t.target
    FROM p LEFT JOIN t USING (day, material_code) ORDER BY p.day, p.material_code`
}

export type FleetCycleRow = {
  fleetId: string
  fleetName: string
  materialCode: string
  ritase: number
  volume: number
  queueLoadS: number
  loadS: number
  haulS: number
  queueDumpS: number
  dumpS: number
  returnS: number
  totalS: number
  queueHours: number
}

export async function cycleByFleet(from: Date, to: Date) {
  return db()<FleetCycleRow[]>`
    SELECT c.fleet_id, max(f.name) AS fleet_name, max(c.material_code) AS material_code,
           count(*)::int AS ritase, sum(c.payload) AS volume,
           avg(c.queue_load_s)::float8 AS queue_load_s, avg(c.load_s)::float8 AS load_s, avg(c.haul_s)::float8 AS haul_s,
           avg(coalesce(c.queue_dump_s, 0))::float8 AS queue_dump_s, avg(c.dump_s)::float8 AS dump_s,
           avg(c.return_s) FILTER (WHERE c.return_s IS NOT NULL AND c.return_s < ${maxCycleS()})::float8 AS return_s,
           avg(c.total_s) FILTER (WHERE c.total_s IS NOT NULL AND c.total_s < ${maxCycleS()})::float8 AS total_s,
           (sum(coalesce(c.queue_load_s, 0)) / 3600.0)::float8 AS queue_hours
    FROM cycle c JOIN fleet f ON f.id = c.fleet_id
    WHERE c.dump_end_at >= ${from} AND c.dump_end_at < ${to} AND c.status <> 'suspect' AND c.fleet_id IS NOT NULL
    GROUP BY c.fleet_id ORDER BY c.fleet_id`
}

/** Detik per status per unit, dipotong di batas periode. */
export async function statusSecondsByUnit(from: Date, to: Date) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<{ unitId: string; cls: string; status: keyof StatusSeconds; seconds: number }[]>`
    SELECT s.unit_id, u.class AS cls, s.status, sum(s.seconds)::float8 AS seconds
    FROM (${src}) s JOIN unit u ON u.id = s.unit_id
    GROUP BY 1, 2, 3`
}

/** Detik Delay dan Standby per unit per alasan. Semua alasan ikut, jadi jumlahnya sama dengan `statusSecondsByUnit`. */
export async function idleByReason(from: Date, to: Date) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<
    { unitId: string; cls: string; status: 'standby' | 'delay'; reason: string | null; seconds: number }[]
  >`
    SELECT s.unit_id, u.class AS cls, s.status, coalesce(d.name, s.reason_code) AS reason, sum(s.seconds)::float8 AS seconds
    FROM (${src}) s JOIN unit u ON u.id = s.unit_id LEFT JOIN delay_code d ON d.code = s.reason_code
    WHERE s.status IN ('standby', 'delay')
    GROUP BY 1, 2, 3, 4 ORDER BY s.unit_id, s.status, seconds DESC`
}

/** Istirahat, sholat, ISHOMA, ganti shift & P2H: bukan kendala, tidak masuk pareto. */
const NOT_A_PROBLEM = ['S03', 'S04', 'S12', 'S13']

/** Jam unit Standby/Delay per alasan (problem productivity). `weights` = cuma bagian kelompok hauling itu. */
export async function lossByReason(from: Date, to: Date, weights: ReadonlyMap<string, number> | null = null) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<{ reasonCode: string; name: string; hours: number }[]>`
    SELECT s.reason_code, d.name, (sum(s.seconds * ${weights ? db()`w.share` : db()`1`}) / 3600)::float8 AS hours
    FROM (${src}) s JOIN delay_code d ON d.code = s.reason_code
    ${weights ? db()`JOIN ${weightRows(weights)} ON w.unit_id = s.unit_id` : db()``}
    WHERE s.status IN ('standby', 'delay') AND s.reason_code <> ALL(${NOT_A_PROBLEM}::text[])
    GROUP BY 1, 2 ORDER BY hours DESC`
}

/**
 * Excavator -> satu fleet per periode: fleet yang paling banyak dia muat, kalau tidak memuat apa pun fleet aktifnya.
 * Bukan `fleet.loader_unit_id` langsung: setelah ganti excavator, fleet donor (nonaktif) masih menunjuk excavator
 * yang sama, jadi BBM dan jamnya terhitung di dua fleet dan excavator yang rusak hilang.
 */
function loaderFleet(from: Date, to: Date) {
  return db()`
    SELECT DISTINCT ON (unit_id) unit_id, fleet_id FROM (
      SELECT loader_unit_id AS unit_id, fleet_id, count(*) AS n FROM cycle
      WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
        AND loader_unit_id IS NOT NULL AND fleet_id IS NOT NULL
      GROUP BY 1, 2
      UNION ALL SELECT loader_unit_id, id, 0 FROM fleet WHERE is_active AND loader_unit_id IS NOT NULL
    ) x
    ORDER BY unit_id, n DESC, fleet_id`
}

/**
 * Jam Standby/Delay per alasan per fleet. Truk ikut fleet tempat ritasenya paling banyak di periode,
 * excavator lewat `loaderFleet` (aturan yang sama).
 */
export async function lossByFleet(from: Date, to: Date) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<{ fleetId: string; name: string; hours: number }[]>`
    WITH uf AS (
      (SELECT DISTINCT ON (unit_id) unit_id, fleet_id FROM cycle
       WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' AND fleet_id IS NOT NULL
       GROUP BY unit_id, fleet_id ORDER BY unit_id, count(*) DESC)
      UNION (${loaderFleet(from, to)})
    )
    SELECT uf.fleet_id, d.name, (sum(s.seconds) / 3600)::float8 AS hours
    FROM (${src}) s JOIN uf USING (unit_id) JOIN delay_code d ON d.code = s.reason_code
    WHERE s.status IN ('standby', 'delay') AND s.reason_code <> ALL(${NOT_A_PROBLEM}::text[])
    GROUP BY 1, 2 ORDER BY hours DESC`
}

/** Jam breakdown per kategori, dipotong di batas periode. `weights` = cuma bagian kelompok hauling itu. */
export async function breakdownHoursByCategory(
  from: Date,
  to: Date,
  weights: ReadonlyMap<string, number> | null = null,
) {
  return db()<{ code: string; category: string; hours: number }[]>`
    SELECT c.code, c.name AS category,
           (sum(EXTRACT(EPOCH FROM (LEAST(coalesce(b.resolved_at, ${to}::timestamptz), ${to}::timestamptz) - GREATEST(b.reported_at, ${from}::timestamptz))) * ${weights ? db()`w.share` : db()`1`}) / 3600)::float8 AS hours
    FROM breakdown b JOIN breakdown_category c ON c.code = b.category_code
    ${weights ? db()`JOIN ${weightRows(weights)} ON w.unit_id = b.unit_id` : db()``}
    WHERE b.reported_at < ${to} AND coalesce(b.resolved_at, ${to}::timestamptz) > ${from}
    GROUP BY 1, 2 ORDER BY hours DESC`
}

/**
 * Jam satu kendala pareto di [from, to): `dc:<kode>` = jam Standby/Delay alasan itu, `bd:<kode>` = jam breakdown
 * kategori itu (dipotong di batas periode). Sama dengan angka batangnya di Ringkasan.
 */
export async function problemHours(key: string, from: Date, to: Date): Promise<number> {
  const [kind, code] = key.split(':')
  if (kind === 'bd') {
    const [row] = await db()<{ hours: number }[]>`
      SELECT coalesce(sum(EXTRACT(EPOCH FROM (LEAST(coalesce(resolved_at, ${to}::timestamptz), ${to}::timestamptz) - GREATEST(reported_at, ${from}::timestamptz)))) / 3600, 0)::float8 AS hours
      FROM breakdown WHERE category_code = ${code ?? ''} AND reported_at < ${to} AND coalesce(resolved_at, ${to}::timestamptz) > ${from}`
    return row?.hours ?? 0
  }
  const src = (await stateSeconds(db(), from, to)).query
  const [row] = await db()<{ hours: number }[]>`
    SELECT coalesce(sum(s.seconds) / 3600, 0)::float8 AS hours FROM (${src}) s
    WHERE s.status IN ('standby', 'delay') AND s.reason_code = ${code ?? ''}`
  return row?.hours ?? 0
}

/** Nama kendala untuk kunci pareto (nama delay_code / breakdown_category), null kalau kodenya tidak ada. */
export async function problemName(key: string): Promise<string | null> {
  const [kind, code] = key.split(':')
  const [row] =
    kind === 'bd'
      ? await db()<{ name: string }[]>`SELECT name FROM breakdown_category WHERE code = ${code ?? ''}`
      : await db()<{ name: string }[]>`
          SELECT name FROM delay_code WHERE code = ${code ?? ''} AND code <> ALL(${NOT_A_PROBLEM}::text[])`
  return row?.name ?? null
}

/** Ritase per jam per fleet. */
export async function ritaseHourlyByFleet(from: Date, to: Date) {
  return db()<{ hour: Date; fleetId: string; ritase: number }[]>`
    SELECT date_trunc('hour', dump_end_at) AS hour, fleet_id, count(*)::int AS ritase
    FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' AND fleet_id IS NOT NULL
    GROUP BY 1, 2 ORDER BY 1`
}

/** Volume per fleet per jam ke-n shift (slot dihitung dari jam mulai tiap shift). */
export async function fleetShiftSlots(from: Date, to: Date, shifts: { start: Date; end: Date }[]) {
  if (shifts.length === 0) return []
  return db()<{ fleetId: string; shiftStart: Date; slot: number; volume: number }[]>`
    SELECT c.fleet_id, s.start AS shift_start, floor(EXTRACT(EPOCH FROM (c.dump_end_at - s.start)) / 3600)::int AS slot,
           sum(c.payload)::float8 AS volume
    FROM cycle c
    JOIN unnest(${shifts.map((s) => s.start.toISOString())}::timestamptz[], ${shifts.map((s) => s.end.toISOString())}::timestamptz[]) AS s(start, stop)
      ON c.dump_end_at >= s.start AND c.dump_end_at < s.stop
    WHERE c.dump_end_at >= ${from} AND c.dump_end_at < ${to} AND c.status <> 'suspect' AND c.fleet_id IS NOT NULL
    GROUP BY 1, 2, 3`
}

/** Fleet + front loading + produktivitas rencana per jam (kalibrasi Setting fleet). */
export async function fleetPlans() {
  return db()<
    {
      fleetId: string
      fleetName: string
      frontName: string
      materialCode: string
      planPerHour: number | null
      isActive: boolean
    }[]
  >`
    SELECT f.id AS fleet_id, f.name AS fleet_name, g.name AS front_name, f.material_code,
           (f.calibration->>'productivity_per_hour')::float8 AS plan_per_hour, f.is_active
    FROM fleet f JOIN geofence g ON g.id = f.load_geofence_id ORDER BY length(f.id), f.id`
}

export type FuelUnitRow = {
  unitId: string
  cls: string
  modelId: string
  inL: number
  outL: number
  usedL: number
  engineH: number
  idleH: number
  idleFuelL: number
  standardLph: number | null
}

export async function fuelByUnit(from: Date, to: Date) {
  return db()<FuelUnitRow[]>`
    WITH f AS (
      SELECT unit_id, sum(fuel_in_l) AS in_l, sum(fuel_out_l) AS out_l, sum(fuel_used_l) AS used_l,
             (sum(engine_s) / 3600.0)::float8 AS engine_h, (sum(idle_s) / 3600.0)::float8 AS idle_h, sum(idle_fuel_l) AS idle_fuel_l
      FROM fuel_hourly WHERE hour_start >= ${from} AND hour_start < ${to} GROUP BY unit_id
    )
    -- join master setelah agregasi: GROUP BY kolom jsonb specs 6x lebih lambat
    SELECT f.unit_id, u.class AS cls, u.model_id, f.in_l, f.out_l, f.used_l, f.engine_h, f.idle_h, f.idle_fuel_l,
           (m.specs->'fuel'->>'working_lph')::float8 AS standard_lph
    FROM f JOIN unit u ON u.id = f.unit_id JOIN equipment_model m ON m.id = u.model_id ORDER BY f.used_l DESC`
}

export async function fuelByFleet(from: Date, to: Date) {
  return db()<{ fleetId: string; materialCode: string; volume: number; liter: number }[]>`
    WITH prod AS (
      SELECT fleet_id, max(material_code) AS material_code, sum(payload) AS volume FROM cycle
      WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' AND fleet_id IS NOT NULL GROUP BY fleet_id
    ), truck AS (
      SELECT fa.fleet_id, sum(fh.fuel_used_l) AS liter FROM fuel_hourly fh
      JOIN fleet_assignment fa ON fa.unit_id = fh.unit_id AND fh.hour_start >= fa.started_at AND fh.hour_start < coalesce(fa.ended_at, 'infinity')
      WHERE fh.hour_start >= ${from} AND fh.hour_start < ${to} AND fa.fleet_id IS NOT NULL GROUP BY fa.fleet_id
    ), lf AS (${loaderFleet(from, to)}
    ), loader AS (
      SELECT lf.fleet_id, sum(fh.fuel_used_l) AS liter FROM lf JOIN fuel_hourly fh ON fh.unit_id = lf.unit_id
      WHERE fh.hour_start >= ${from} AND fh.hour_start < ${to} GROUP BY lf.fleet_id
    )
    SELECT p.fleet_id, p.material_code, p.volume, coalesce(t.liter, 0) + coalesce(l.liter, 0) AS liter
    FROM prod p LEFT JOIN truck t USING (fleet_id) LEFT JOIN loader l USING (fleet_id) ORDER BY p.fleet_id`
}

export async function fuelHourlyUnit(unitId: string, from: Date, to: Date) {
  return db()<{ hour: Date; usedL: number; engineS: number; idleFuelL: number }[]>`
    SELECT hour_start AS hour, fuel_used_l AS used_l, engine_s, idle_fuel_l FROM fuel_hourly
    WHERE unit_id = ${unitId} AND hour_start >= ${from} AND hour_start < ${to} ORDER BY hour_start`
}

export async function refuels(from: Date, to: Date, unitId?: string) {
  return db()<
    {
      id: number
      unitId: string
      ts: Date
      liters: number
      hm: number | null
      consumedSincePrevL: number | null
      deviationPct: number | null
      source: string
      fuelman: string | null
    }[]
  >`
    SELECT id, unit_id, ts, liters, hm, consumed_since_prev_l, deviation_pct, source, fuelman FROM refuel_event
    WHERE ts >= ${from} AND ts < ${to} AND (${unitId ?? null}::text IS NULL OR unit_id = ${unitId ?? null})
    ORDER BY ts DESC LIMIT 500`
}

export type UnitCycleRow = {
  unitId: string
  operatorName: string | null
  fleetId: string | null
  /** front loading ritase terakhir */
  frontName: string | null
  materialCode: string
  ritase: number
  volume: number
  avgPayload: number
  avgCycleS: number | null
  avgQueueS: number | null
  workH: number
}

export async function cyclesByUnit(from: Date, to: Date, group: HaulGroup | null = null) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<UnitCycleRow[]>`
    WITH a AS (
      SELECT unit_id, max(dump_end_at) AS last_at, max(material_code) AS material_code,
             count(*)::int AS ritase, sum(payload) AS volume, avg(payload)::float8 AS avg_payload,
             avg(total_s) FILTER (WHERE total_s < ${maxCycleS()})::float8 AS avg_cycle_s, avg(queue_load_s)::float8 AS avg_queue_s
      FROM cycle WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect' ${inGroup(group)}
      GROUP BY unit_id
    ), c AS (
      -- operator/fleet/front dari ritase terakhir (lewat index unit, bukan array_agg yang mengurutkan semua baris)
      SELECT a.*, l.operator_id, l.fleet_id, l.load_geofence_id FROM a
      CROSS JOIN LATERAL (
        SELECT operator_id, fleet_id, load_geofence_id FROM cycle
        WHERE unit_id = a.unit_id AND dump_end_at = a.last_at AND status <> 'suspect' ORDER BY id DESC LIMIT 1
      ) l
    ), w AS (
      SELECT unit_id, (sum(seconds) / 3600)::float8 AS work_h FROM (${src}) s WHERE status IN ('operating', 'delay') GROUP BY unit_id
    )
    SELECT c.unit_id, o.full_name AS operator_name, c.fleet_id, g.name AS front_name, c.material_code, c.ritase, c.volume,
           c.avg_payload, c.avg_cycle_s, c.avg_queue_s, coalesce(w.work_h, 0) AS work_h
    FROM c LEFT JOIN w USING (unit_id) LEFT JOIN operator o ON o.id = c.operator_id
    LEFT JOIN geofence g ON g.id = c.load_geofence_id ORDER BY c.unit_id`
}

export async function cyclesForUnit(unitId: string, from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<
    {
      id: number
      dumpEndAt: Date
      fleetId: string | null
      frontName: string | null
      payload: number
      payloadSource: string
      queueLoadS: number | null
      loadS: number | null
      haulS: number | null
      dumpS: number | null
      returnS: number | null
      totalS: number | null
      status: string
      suspectReason: string | null
      source: string
    }[]
  >`
    SELECT c.id, c.dump_end_at, c.fleet_id, g.name AS front_name, c.payload, c.payload_source, c.queue_load_s, c.load_s,
           c.haul_s, c.dump_s, c.return_s, c.total_s, c.status, c.suspect_reason, c.source
    FROM cycle c LEFT JOIN geofence g ON g.id = c.load_geofence_id WHERE c.unit_id = ${unitId} AND dump_end_at >= ${from} AND dump_end_at < ${to} ${inGroup(group, 'c')} ORDER BY dump_end_at DESC LIMIT 500`
}

export async function suspects(from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<
    {
      id: number
      unitId: string
      dumpEndAt: Date
      suspectReason: string | null
      fleetId: string | null
      payload: number
    }[]
  >`
    SELECT id, unit_id, dump_end_at, suspect_reason, fleet_id, payload FROM cycle
    WHERE dump_end_at >= ${from} AND dump_end_at < ${to} AND status = 'suspect' ${inGroup(group)}
    ORDER BY dump_end_at DESC LIMIT 200`
}

/** Produksi per front loading (excavator tidak dipantau sejak fleet dikunci front). */
export async function frontProduction(from: Date, to: Date, group: HaulGroup | null = null) {
  return db()<{ frontId: string; frontName: string; volume: number; materialCode: string; ritase: number }[]>`
    SELECT c.load_geofence_id AS front_id, g.name AS front_name, sum(c.payload)::float8 AS volume,
           max(c.material_code) AS material_code, count(*)::int AS ritase
    FROM cycle c JOIN geofence g ON g.id = c.load_geofence_id
    WHERE c.dump_end_at >= ${from} AND c.dump_end_at < ${to} AND c.status <> 'suspect' ${inGroup(group, 'c')}
    GROUP BY 1, 2 ORDER BY 1`
}

export type OverspeedRow = {
  id: number
  unitId: string
  operatorId: string | null
  operatorName: string | null
  startedAt: Date
  durationS: number | null
  maxSpeedKmh: number
  speedLimitKmh: number
  severity: 'minor' | 'major' | 'critical'
  locationLabel: string | null
  lon: number
  lat: number
  status: string
  notes: string | null
  handledBy: string | null
}

export async function overspeeds(from: Date, to: Date, unitId?: string, limit = 500) {
  return db()<OverspeedRow[]>`
    SELECT e.id, e.unit_id, e.operator_id, o.full_name AS operator_name, e.started_at, e.duration_s, e.max_speed_kmh, e.speed_limit_kmh,
           e.severity, e.location_label, ST_X(e.geom) AS lon, ST_Y(e.geom) AS lat, e.status, e.notes, e.handled_by
    FROM overspeed_event e LEFT JOIN operator o ON o.id = e.operator_id
    WHERE e.started_at >= ${from} AND e.started_at < ${to}
      AND (${unitId ?? null}::text IS NULL OR e.unit_id = ${unitId ?? null})
    ORDER BY e.started_at DESC LIMIT ${limit}`
}

export async function operatorSafety(from: Date, to: Date) {
  const src = (await stateSeconds(db(), from, to)).query
  return db()<
    {
      operatorId: string
      name: string
      crew: string
      minor: number
      major: number
      critical: number
      workH: number
    }[]
  >`
    WITH o AS (
      SELECT operator_id, count(*) FILTER (WHERE severity = 'minor')::int AS minor, count(*) FILTER (WHERE severity = 'major')::int AS major,
             count(*) FILTER (WHERE severity = 'critical')::int AS critical
      FROM overspeed_event WHERE started_at >= ${from} AND started_at < ${to} AND operator_id IS NOT NULL GROUP BY 1
    ), w AS (
      SELECT operator_id, (sum(seconds) / 3600)::float8 AS work_h FROM (${src}) s
      WHERE status IN ('operating', 'delay') AND operator_id IS NOT NULL GROUP BY 1
    )
    SELECT w.operator_id, op.full_name AS name, op.crew, coalesce(o.minor, 0) AS minor, coalesce(o.major, 0) AS major,
           coalesce(o.critical, 0) AS critical, w.work_h
    FROM w JOIN operator op ON op.id = w.operator_id LEFT JOIN o USING (operator_id)
    WHERE op.role IN ('operator', 'operator_spare') ORDER BY (coalesce(o.minor, 0) * 3 + coalesce(o.major, 0) * 8 + coalesce(o.critical, 0) * 20) DESC, w.work_h DESC`
}

export async function zoneViolations(from: Date, to: Date, limit = 100) {
  return db()<
    {
      id: number
      unitId: string | null
      title: string
      locationLabel: string | null
      createdAt: Date
      status: string
    }[]
  >`
    SELECT id, unit_id, title, location_label, created_at, status FROM alert
    WHERE type = 'geofence_violation' AND created_at >= ${from} AND created_at < ${to} ORDER BY created_at DESC LIMIT ${limit}`
}

/** Fatigue dari dashcam = alert type fatigue; operator dari payload yang ditulis worker. Tindak lanjut lewat Fleet Update. */
export async function fatigueEvents(from: Date, to: Date, unitId?: string, limit = 200) {
  return db()<
    {
      id: number
      unitId: string | null
      operatorName: string | null
      severity: 'warning' | 'critical'
      locationLabel: string | null
      createdAt: Date
      status: string
    }[]
  >`
    SELECT a.id, a.unit_id, o.full_name AS operator_name, a.severity, a.location_label, a.created_at, a.status
    FROM alert a LEFT JOIN operator o ON o.id = a.payload->>'operatorId'
    WHERE a.type = 'fatigue' AND a.created_at >= ${from} AND a.created_at < ${to}
      AND (${unitId ?? null}::text IS NULL OR a.unit_id = ${unitId ?? null})
    ORDER BY a.created_at DESC LIMIT ${limit}`
}

/** `unitIds` = cuma unit ini (tab kelompok hauling), null = semua. */
export async function breakdownStats(from: Date, to: Date, unitIds: string[] | null = null) {
  const sql = db()
  const only = unitIds ? sql`AND unit_id = ANY(${unitIds}::text[])` : sql``
  const [cats, mttr] = await Promise.all([
    sql<{ code: string; name: string; count: number; hours: number }[]>`
      SELECT c.code, c.name, count(*)::int AS count,
             (sum(EXTRACT(EPOCH FROM (coalesce(b.resolved_at, ${to}::timestamptz) - b.reported_at))) / 3600)::float8 AS hours
      FROM breakdown b JOIN breakdown_category c ON c.code = b.category_code
      WHERE b.reported_at >= ${from} AND b.reported_at < ${to} ${only} GROUP BY 1, 2 ORDER BY count DESC`,
    sql<{ count: number; mttrMin: number | null; responseMin: number | null }[]>`
      SELECT count(*)::int AS count,
             (avg(EXTRACT(EPOCH FROM (resolved_at - reported_at))) FILTER (WHERE resolved_at IS NOT NULL) / 60)::float8 AS mttr_min,
             (avg(EXTRACT(EPOCH FROM (acknowledged_at - reported_at))) FILTER (WHERE acknowledged_at IS NOT NULL) / 60)::float8 AS response_min
      FROM breakdown WHERE reported_at >= ${from} AND reported_at < ${to} ${only}`,
  ])
  return { categories: cats, summary: mttr[0] ?? { count: 0, mttrMin: null, responseMin: null } }
}

/** Tandai overspeed; status selain 'acknowledged' ikut menutup alert-nya. Dipanggil di dalam transaksi (#44). */
export async function updateOverspeed(
  tx: Tx,
  id: number,
  p: { status: string; notes: string | null; userId: string; at: Date },
) {
  const [row] = await tx<{ id: number }[]>`
    UPDATE overspeed_event SET status = ${p.status}, notes = coalesce(${p.notes}, notes), handled_by = ${p.userId}, handled_at = ${p.at}
    WHERE id = ${id} RETURNING id`
  return row ?? null
}

export async function resolveOverspeedAlert(
  tx: Tx,
  id: number,
  p: { note: string | null; userId: string; at: Date },
) {
  const [a] = await tx<{ id: number }[]>`
    UPDATE alert SET status = 'resolved', resolved_at = ${p.at}, resolved_by = ${p.userId}
    WHERE ref_table = 'overspeed_event' AND ref_id = ${id} AND status IN ('open', 'acknowledged', 'in_progress') RETURNING id`
  if (a)
    await tx`INSERT INTO alert_activity (alert_id, ts, actor, action, note) VALUES (${a.id}, ${p.at}, ${p.userId}, 'resolved', ${p.note})`
  return a ?? null
}

/**
 * Satu sesi operator untuk rincian P2H: jawaban (jsonb), poin template yang dipakai sesi itu, form bugar.
 * Kolom operator dipilih satu per satu supaya `sim_profile` tidak ikut. Null = sesi tidak ada.
 */
export async function p2hSession(id: number): Promise<RawP2hSession | null> {
  const [row] = await db()<RawP2hSession[]>`
    SELECT s.id, s.shift_date::text AS shift_date, s.shift_code, s.unit_id, s.source, s.login_at, s.p2h,
           o.full_name AS operator_name, o.employee_no, o.crew,
           t.title AS template_title, t.doc_no, t.revision, t.danger_codes,
           coalesce((
             SELECT jsonb_agg(jsonb_build_object(
               'key', i.item_key, 'sectionCode', i.section_code, 'sectionTitle', i.section_title,
               'label', i.label, 'dangerCode', i.danger_code) ORDER BY i.sort, i.item_key)
             FROM p2h_item i WHERE i.template_id = t.id
           ), '[]') AS items,
           fc.slept_6h, fc.on_medication, fc.has_problem, fc.ready, fc.submitted_at AS fit_at
    FROM operator_session s
    JOIN operator o ON o.id = s.operator_id
    LEFT JOIN p2h_template t ON t.id = s.p2h->>'templateId'
    LEFT JOIN fit_check fc ON fc.session_id = s.id
    WHERE s.id = ${id}`
  return row ?? null
}

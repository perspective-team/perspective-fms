import 'server-only'
import { db } from '../../db'

export type UnitRow = {
  id: string
  cls: string
  modelId: string
  brand: string
  model: string
  icon: string
  year: number | null
  role: string | null
  fleetId: string | null
  hasTablet: boolean
  hasDashcam: boolean
  payloadSource: string | null
  ratedPayloadT: number | null
  crewAId: string | null
  crewAName: string | null
  crewBId: string | null
  crewBName: string | null
}

export async function listUnits(): Promise<UnitRow[]> {
  return db()<UnitRow[]>`
    SELECT u.id, u.class AS cls, u.model_id, m.brand, m.model, m.icon, u.year, u.role,
           fa.fleet_id,
           (u.devices->>'tablet') IS NOT NULL AS has_tablet,
           (u.devices->>'dashcam') IS NOT NULL AS has_dashcam,
           m.specs->>'payload_source' AS payload_source,
           (m.specs->>'rated_payload_t')::float8 AS rated_payload_t,
           ra.operator_id AS crew_a_id, oa.full_name AS crew_a_name,
           rb.operator_id AS crew_b_id, ob.full_name AS crew_b_name
    FROM unit u
    JOIN equipment_model m ON m.id = u.model_id
    LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    LEFT JOIN unit_roster ra ON ra.unit_id = u.id AND ra.crew = 'A'
    LEFT JOIN operator oa ON oa.id = ra.operator_id
    LEFT JOIN unit_roster rb ON rb.unit_id = u.id AND rb.crew = 'B'
    LEFT JOIN operator ob ON ob.id = rb.operator_id
    WHERE u.is_active
    ORDER BY u.id`
}

export type UnitShiftStats = {
  ritase: number
  volume: number
  avgCycleS: number | null
  avgQueueS: number | null
  fuelUsedL: number
  overspeed: number
}

export async function unitShiftStats(
  unitId: string,
  shiftDate: string,
  shiftCode: string,
  start: Date,
  end: Date,
) {
  const sql = db()
  const [c] = await sql<
    { ritase: number; volume: number; avgCycleS: number | null; avgQueueS: number | null }[]
  >`
    SELECT count(*)::int AS ritase, coalesce(sum(payload), 0) AS volume, avg(total_s)::float8 AS avg_cycle_s,
           avg(queue_load_s)::float8 AS avg_queue_s
    FROM cycle WHERE unit_id = ${unitId} AND shift_date = ${shiftDate} AND shift_code = ${shiftCode} AND status <> 'suspect'`
  const [f] = await sql<{ liter: number }[]>`
    SELECT coalesce(sum(fuel_used_l), 0) AS liter FROM fuel_hourly
    WHERE unit_id = ${unitId} AND hour_start >= ${start} AND hour_start < ${end}`
  const [o] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM overspeed_event WHERE unit_id = ${unitId} AND started_at >= ${start} AND started_at < ${end}`
  return {
    ritase: c?.ritase ?? 0,
    volume: c?.volume ?? 0,
    avgCycleS: c?.avgCycleS ?? null,
    avgQueueS: c?.avgQueueS ?? null,
    fuelUsedL: f?.liter ?? 0,
    overspeed: o?.n ?? 0,
  } satisfies UnitShiftStats
}

export async function unitExists(id: string): Promise<boolean> {
  const [r] = await db()<{ id: string }[]>`SELECT id FROM unit WHERE id = ${id}`
  return !!r
}

/** Unit ada dan masih aktif (halaman detail: unit nonaktif = 404). */
export async function unitActive(id: string): Promise<boolean> {
  const [r] = await db()<{ id: string }[]>`SELECT id FROM unit WHERE id = ${id} AND is_active`
  return !!r
}

/** Kelas unit (dump_truck, excavator, ...), null kalau unit tidak ada. */
export async function unitClass(id: string): Promise<string | null> {
  const [r] = await db()<{ cls: string }[]>`SELECT class AS cls FROM unit WHERE id = ${id}`
  return r?.cls ?? null
}

/** HM terakhir tiap unit aktif: HM telemetri terakhir yang terisi, kalau tidak ada `hm_start`. */
export async function lastHmByUnit(unitId?: string): Promise<{ unitId: string; hm: number }[]> {
  return db()<{ unitId: string; hm: number }[]>`
    SELECT u.id AS unit_id, coalesce(t.hm, u.hm_start)::float8 AS hm
    FROM unit u
    LEFT JOIN LATERAL (
      SELECT hm FROM telemetry WHERE unit_id = u.id AND hm IS NOT NULL ORDER BY ts DESC LIMIT 1
    ) t ON true
    WHERE u.is_active AND (${unitId ?? null}::text IS NULL OR u.id = ${unitId ?? null})
    ORDER BY u.id`
}

/**
 * HMBD: HM saat breakdown terakhir unit ini dilaporkan (snapshot, bukan jam perbaikan),
 * plus jam laporannya dan jam mesin hidup selama breakdown itu. Null kalau belum pernah tercatat.
 */
export async function lastBreakdownHm(
  unitId: string,
): Promise<{ hm: number; reportedAt: Date; engineSeconds: number | null } | null> {
  const [r] = await db()<{ hm: number; reportedAt: Date; engineSeconds: number | null }[]>`
    SELECT hm_at_report::float8 AS hm, reported_at, engine_seconds FROM breakdown
    WHERE unit_id = ${unitId} AND hm_at_report IS NOT NULL
    ORDER BY reported_at DESC LIMIT 1`
  return r ?? null
}

/** Jam login sesi operator yang masih terbuka (terbaru) di unit ini. */
export async function openLoginAt(unitId: string): Promise<Date | null> {
  const [r] = await db()<{ loginAt: Date }[]>`
    SELECT login_at FROM operator_session WHERE unit_id = ${unitId} AND logout_at IS NULL
    ORDER BY login_at DESC LIMIT 1`
  return r?.loginAt ?? null
}

export type TrackPoint = { t: number; lon: number; lat: number; spd: number; hdg: number | null }

/** Jejak GPS tersimpan (tiap ~5 detik) untuk playback. */
export async function track(unitId: string, from: Date, to: Date): Promise<TrackPoint[]> {
  const rows = await db()<
    { ts: Date; lon: number; lat: number; speedKmh: number; headingDeg: number | null }[]
  >`
    SELECT ts, ST_X(geom) AS lon, ST_Y(geom) AS lat, speed_kmh, heading_deg FROM telemetry
    WHERE unit_id = ${unitId} AND ts >= ${from} AND ts < ${to} ORDER BY ts LIMIT 20000`
  return rows.map((r) => ({ t: r.ts.getTime(), lon: r.lon, lat: r.lat, spd: r.speedKmh, hdg: r.headingDeg }))
}

export type ActivitySpanRow = {
  from: number
  to: number
  st: string
  act: string | null
  rs: string | null
  rsName: string | null
}

/** Rentang status + aktivitas (unit_state_log) dipotong ke jendela, untuk pita aktivitas playback. */
export async function trackActivity(unitId: string, from: Date, to: Date): Promise<ActivitySpanRow[]> {
  const rows = await db()<
    {
      a: Date
      b: Date
      status: string
      activity: string | null
      reasonCode: string | null
      reasonName: string | null
    }[]
  >`
    SELECT greatest(l.started_at, ${from}) AS a, least(coalesce(l.ended_at, ${to}), ${to}) AS b,
           l.status, l.activity, l.reason_code, d.name AS reason_name
    FROM unit_state_log l
    LEFT JOIN delay_code d ON d.code = l.reason_code
    WHERE l.unit_id = ${unitId} AND l.started_at < ${to} AND coalesce(l.ended_at, ${to}) > ${from}
      AND coalesce(l.ended_at, ${to}) > l.started_at -- interval 0 detik jangan menghabiskan LIMIT
    ORDER BY l.started_at LIMIT 20000`
  return rows
    .filter((r) => r.b > r.a)
    .map((r) => ({
      from: r.a.getTime(),
      to: r.b.getTime(),
      st: r.status,
      act: r.activity,
      rs: r.reasonCode,
      rsName: r.reasonName,
    }))
}

export async function trackEvents(unitId: string, from: Date, to: Date) {
  return db()<{ ts: Date; kind: string; label: string }[]>`
    SELECT started_at AS ts, 'overspeed' AS kind, concat('Overspeed ', round(max_speed_kmh), ' km/jam') AS label
      FROM overspeed_event WHERE unit_id = ${unitId} AND started_at >= ${from} AND started_at < ${to}
    UNION ALL
    SELECT reported_at, 'breakdown', 'Breakdown' FROM breakdown WHERE unit_id = ${unitId} AND reported_at >= ${from} AND reported_at < ${to}
    UNION ALL
    SELECT dump_end_at, 'cycle', 'Ritase selesai' FROM cycle WHERE unit_id = ${unitId} AND dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
    ORDER BY 1`
}

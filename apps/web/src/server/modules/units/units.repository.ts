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
    FROM cycle WHERE unit_id = ${unitId} AND shift_date = ${shiftDate} AND shift_code = ${shiftCode} AND status = 'valid'`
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

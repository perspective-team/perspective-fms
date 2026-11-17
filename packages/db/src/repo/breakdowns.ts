/** SQL breakdown (dipakai worker & web). */
import type { Db } from '../client'

export type NewBreakdown = {
  unitId: string
  operatorId: string | null
  categoryCode: string
  description: string | null
  source: 'tablet' | 'dispatcher' | 'telematics' | 'backfill'
  locationLabel: string | null
  lon: number | null
  lat: number | null
  reportedAt: Date
  /** HM dari telemetri live saat dilaporkan */
  hm?: number | null
}

/** null = unit sudah punya breakdown terbuka (index unik `breakdown_one_open`, request bersamaan yang kalah). */
export async function insertBreakdown(sql: Db, b: NewBreakdown): Promise<number | null> {
  const geom =
    b.lon != null && b.lat != null ? sql`ST_SetSRID(ST_MakePoint(${b.lon}, ${b.lat}), 4326)` : sql`NULL`
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO breakdown (unit_id, operator_id, category_code, description, source, location_label, geom, reported_at,
                           hm_at_report)
    VALUES (${b.unitId}, ${b.operatorId}, ${b.categoryCode}, ${b.description}, ${b.source}, ${b.locationLabel},
            ${geom}, ${b.reportedAt}, ${b.hm ?? null})
    ON CONFLICT (unit_id) WHERE status <> 'resolved' DO NOTHING
    RETURNING id`
  return row?.id ?? null
}

export async function latestOpenBreakdownId(sql: Db, unitId: string): Promise<number | null> {
  const [row] = await sql<{ id: number }[]>`
    SELECT id FROM breakdown WHERE unit_id = ${unitId} AND status <> 'resolved' ORDER BY reported_at DESC LIMIT 1`
  return row?.id ?? null
}

export async function resolveBreakdown(
  sql: Db,
  id: number,
  at: Date,
  engine: { hm: number | null; engineSeconds: number | null } = { hm: null, engineSeconds: null },
): Promise<void> {
  await sql`
    UPDATE breakdown SET status = 'resolved', resolved_at = ${at},
           acknowledged_at = coalesce(acknowledged_at, ${at}),
           mechanic_arrived_at = coalesce(mechanic_arrived_at, ${at}),
           hm_at_resolve = coalesce(${engine.hm}, hm_at_resolve),
           engine_seconds = coalesce(${engine.engineSeconds}, engine_seconds)
    WHERE id = ${id} AND status <> 'resolved'`
}

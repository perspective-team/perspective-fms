import 'server-only'
import { db } from '../../db'

export type FleetRow = {
  id: string
  name: string
  loaderUnitId: string
  materialCode: string
  materialName: string
  materialUnit: string
  isActive: boolean
  loadGeofenceId: string | null
  dumpGeofenceId: string | null
  dumpName: string | null
  haulRouteId: string | null
  returnRouteId: string | null
}

export async function fleets(): Promise<FleetRow[]> {
  return db()<FleetRow[]>`
    SELECT f.id, f.name, f.loader_unit_id, f.material_code, m.name AS material_name, m.unit AS material_unit,
           f.is_active, f.load_geofence_id, f.dump_geofence_id, g.name AS dump_name, f.haul_route_id, f.return_route_id
    FROM fleet f JOIN material m ON m.code = f.material_code LEFT JOIN geofence g ON g.id = f.dump_geofence_id
    ORDER BY f.id`
}

/** Sel grid per derajat: 0,0001 derajat (sekitar 11 m di lintang site). 24 jam seed < 15.000 ruas. */
export const TRAIL_GRID = 10_000

/** Ruas antar dua sel grid (bilangan bulat, sel / TRAIL_GRID = derajat), arah dinormalkan, `n` = jumlah lintasan. */
export type TrailRow = { x1: number; y1: number; x2: number; y2: number; n: number }

/**
 * Jejak dump truck: titik telemetri dibulatkan ke sel grid, pasangan titik berurutan per unit (jeda <= 30 s,
 * sel berbeda) jadi ruas, digabung per ruas. Fleet disaring lewat penugasan yang aktif pada `ts`.
 */
export async function trailSegments(from: Date, to: Date, fleetId: string | null): Promise<TrailRow[]> {
  const sql = db()
  const byFleet = fleetId
    ? sql`JOIN fleet_assignment fa ON fa.unit_id = t.unit_id AND fa.fleet_id = ${fleetId}
          AND t.ts >= fa.started_at AND (fa.ended_at IS NULL OR t.ts < fa.ended_at)`
    : sql``
  return sql<TrailRow[]>`
    WITH p AS (
      SELECT t.unit_id, t.ts,
             round(ST_X(t.geom) * ${TRAIL_GRID})::int AS gx, round(ST_Y(t.geom) * ${TRAIL_GRID})::int AS gy
      FROM telemetry t JOIN unit u ON u.id = t.unit_id ${byFleet}
      WHERE u.class = 'dump_truck' AND t.ts >= ${from} AND t.ts < ${to}
    ), s AS (
      SELECT gx, gy, lag(gx) OVER w AS px, lag(gy) OVER w AS py, ts - lag(ts) OVER w AS gap
      FROM p WINDOW w AS (PARTITION BY unit_id ORDER BY ts)
    ), e AS (
      SELECT CASE WHEN (px, py) < (gx, gy) THEN px ELSE gx END AS x1,
             CASE WHEN (px, py) < (gx, gy) THEN py ELSE gy END AS y1,
             CASE WHEN (px, py) < (gx, gy) THEN gx ELSE px END AS x2,
             CASE WHEN (px, py) < (gx, gy) THEN gy ELSE py END AS y2
      FROM s WHERE gap <= interval '30 seconds' AND (px, py) <> (gx, gy)
    )
    SELECT x1, y1, x2, y2, count(*)::int AS n FROM e GROUP BY x1, y1, x2, y2 ORDER BY x1, y1, x2, y2`
}

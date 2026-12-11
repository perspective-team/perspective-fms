import 'server-only'
import { trailSegments as loadTrail, type TrailRow } from '@fms/db'
import { db } from '../../db'

export type FleetRow = {
  id: string
  name: string
  loaderUnitId: string | null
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

export { TRAIL_GRID, type TrailRow } from '@fms/db'

/** Jejak dump truck (rumus dan rollup per jam di `packages/db/src/repo/trail.ts`). */
export async function trailSegments(
  from: Date,
  to: Date,
  fleetId: string | null,
  cell = 1,
): Promise<TrailRow[]> {
  return loadTrail(db(), from, to, fleetId, cell)
}

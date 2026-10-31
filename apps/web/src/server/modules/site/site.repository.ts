import 'server-only'
import { loadGeofences } from '@fms/db'
import { db } from '../../db'

export async function geofences() {
  return loadGeofences(db())
}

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

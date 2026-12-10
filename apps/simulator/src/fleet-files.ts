/**
 * Data fleet dari file seed (`fleets.json`, `routes.json`, `units.json`, `equipment-models.json`).
 * Dipakai tes, `sim-check`, dan cadangan kalau database tidak bisa dihubungi saat start.
 */
import { type FleetCalibration, type FleetRouteDef, type FleetWorldData, isHauler } from '@fms/shared'
import { masterFiles, type RouteMaster, siteFiles } from '@fms/shared/master'

const toDef = (r: RouteMaster): FleetRouteDef => ({
  id: r.id,
  fromNode: r.from_node,
  toNode: r.to_node,
  edges: r.edges,
  lengthM: r.length_m,
})

export function fleetWorldFromFiles(): FleetWorldData {
  const routes = new Map(siteFiles.routes().map((r) => [r.id, r]))
  const route = (id: string) => {
    const r = routes.get(id)
    if (!r) throw new Error(`Rute ${id} tidak ada di routes.json`)
    return toDef(r)
  }
  const fleets = masterFiles.fleets().map((f) => ({
    id: f.id,
    name: f.name,
    // fleet dikunci front: tanpa unit excavator, waktu muat dari kalibrasi
    loaderId: null,
    material: f.material,
    active: f.active,
    loadGeofenceId: f.load_geofence,
    dumpGeofenceId: f.dump_geofence,
    loadNode: f.load_node,
    dumpNode: f.dump_node,
    haul: route(f.haul_route),
    ret: route(f.return_route),
    calibration: f.calibration as unknown as FleetCalibration,
  }))
  const assignments: Record<string, string | null> = {}
  for (const u of masterFiles.units()) if (isHauler(u.class)) assignments[u.id] = u.fleet_id
  const payloads: Record<string, Record<string, number>> = {}
  for (const m of masterFiles.equipmentModels()) if (m.payload) payloads[m.id] = { ...m.payload }
  return { fleets, assignments, payloads }
}

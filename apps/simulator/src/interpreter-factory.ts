/** Bangun TelemetryInterpreter dari data peta (dipakai sim:check). Worker membangun dari DB. */
import { type GeofenceIndex, prepareRoads, TelemetryInterpreter, type XY } from '@fms/domain'
import { siteFiles } from '@fms/shared/master'
import type { World } from './world'

type Feature = { properties: Record<string, unknown>; geometry: { coordinates: number[][] } }

export function interpreterFromWorld(
  world: World,
  geofences: GeofenceIndex = world.geofences,
): TelemetryInterpreter {
  const roads = prepareRoads(
    world.proj,
    (siteFiles.roadNetwork().features as Feature[]).map((f) => ({
      id: f.properties.id as string,
      road: f.properties.road as string,
      speedLimitKmh: f.properties.speed_limit_kmh as number,
      widthM: (f.properties.width_m as number) ?? null,
      coordinates: f.geometry.coordinates,
    })),
  )
  const dumpPoints = new Map<string, XY>()
  for (const g of geofences.all()) {
    if (g.type === 'dumping' && g.nodeId) dumpPoints.set(g.id, world.nodePt(g.nodeId))
  }
  const interp = new TelemetryInterpreter(world.proj, geofences, roads, dumpPoints)
  interp.setSpeedSigns(world.speedSigns)
  return interp
}

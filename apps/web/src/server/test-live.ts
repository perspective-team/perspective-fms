/**
 * Khusus tes: snapshot status live (`KEYS.liveSnapshot`) untuk semua unit `units.json` di koordinat simpul
 * awalnya, status `operating`, ditimpa `over` per unit.
 */
import type { UnitLive } from '@fms/shared'
import { masterFiles, siteFiles } from '@fms/shared/master'

type NodeFeature = { properties: { id: string }; geometry: { coordinates: [number, number] } }

export function liveSnapshotJson(over: Record<string, Partial<UnitLive>> = {}): string {
  const nodes = new Map(
    (siteFiles.roadNodes().features as NodeFeature[]).map((f) => [f.properties.id, f.geometry.coordinates]),
  )
  const ts = new Date('2026-11-05T02:00:00Z').toISOString()
  const list: UnitLive[] = masterFiles.units().map((u) => {
    const [lon, lat] = nodes.get(u.initial.node) ?? [0, 0]
    return {
      id: u.id,
      lat,
      lon,
      spd: 0,
      hdg: 0,
      st: 'operating',
      rs: null,
      act: null,
      ld: false,
      fl: u.fleet_id,
      loc: u.initial.node,
      cls: u.class,
      modelId: u.model_id,
      reason: null,
      operatorId: null,
      loggedIn: false,
      limit: null,
      ovs: false,
      payload: null,
      fuelLph: null,
      hm: null,
      ign: true,
      zones: [],
      since: ts,
      ts,
      rit: 0,
      ...over[u.id],
    }
  })
  return JSON.stringify(list)
}

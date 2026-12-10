import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  dominantTruckModel,
  fleetCycleBase,
  fleetPlanFigures,
  planSpeedKmh,
  planSteps,
  type TruckSpeedSpec,
  toCalibration,
  travelMinutes,
} from './fleet-plan'
import { type EdgeInput, type NodeInput, RoadGraph } from './graph'

const site = fileURLToPath(new URL('../../../data/site/', import.meta.url))
const master = fileURLToPath(new URL('../../../data/master/', import.meta.url))
const read = (d: string, f: string) => JSON.parse(readFileSync(d + f, 'utf8'))
type F = { properties: Record<string, unknown>; geometry: { coordinates: unknown } }
const edges: EdgeInput[] = (read(site, 'road-network.geojson').features as F[]).map((f) => ({
  ...(f.properties as Omit<EdgeInput, 'coordinates'>),
  coordinates: f.geometry.coordinates as [number, number][],
}))
const nodes: NodeInput[] = (read(site, 'road-nodes.geojson').features as F[]).map((f) => ({
  ...(f.properties as Omit<NodeInput, 'coordinates'>),
  coordinates: f.geometry.coordinates as [number, number],
}))
type R = {
  id: string
  fleet: string | null
  from_node: string
  to_node: string
  edges: { edge: string; dir: 'forward' | 'reverse' }[]
}
const routes = read(site, 'routes.json').routes as R[]
type Fl = {
  id: string
  load_geofence: string
  material: string
  haul_route: string
  return_route: string
  initial_trucks: string[]
  calibration: Record<string, number | string | null>
}
const fleets = read(master, 'fleets.json').fleets as Fl[]
type M = {
  id: string
  payload?: Record<string, number>
  speed?: TruckSpeedSpec
  passes?: Record<string, number>
  cycle_s?: number
  dump_s?: number
  fuel?: { working_lph: number }
}
const models = new Map((read(master, 'equipment-models.json').models as M[]).map((m) => [m.id, m]))
// waktu muat per truk diisi di front loading (Site Editor), bukan dari excavator
type Gf = { properties: { id: string; load_min?: number } }
const loadMinOf = new Map(
  (read(site, 'geofences.geojson').features as Gf[]).map((f) => [f.properties.id, f.properties.load_min]),
)

const g = new RoadGraph(edges, nodes)
const route = (id: string) => {
  const r = routes.find((x) => x.id === id)
  if (!r) throw new Error(`rute ${id} tidak ada`)
  return r
}

function calibrate(fl: Fl) {
  const truckModel = String(fl.calibration.truck_model)
  const tm = models.get(truckModel) as M
  const base = fleetCycleBase({
    loadMin: loadMinOf.get(fl.load_geofence) as number,
    truckDumpS: tm.dump_s ?? 0,
    speeds: tm.speed as TruckSpeedSpec,
    haul: planSteps(g, route(fl.haul_route).edges),
    ret: planSteps(g, route(fl.return_route).edges),
  })
  const plan = fleetPlanFigures(base, {
    trucks: fl.initial_trucks.length,
    payload: tm.payload?.[fl.material] ?? 0,
    truckWorkingLph: tm.fuel?.working_lph ?? 0,
    loaderWorkingLph: 0,
  })
  return toCalibration(base, plan, {
    truckModel,
    unitLabel: String(fl.calibration.unit),
    note: 'x',
  })
}

describe('rumus perencanaan fleet', () => {
  it('kalibrasi F1 sampai F4 sama dengan fleets.json', () => {
    for (const fl of fleets.filter((f) => f.id !== 'F5')) {
      const c = calibrate(fl)
      const want = fl.calibration
      expect(c.truck_model).toBe(want.truck_model)
      expect(c.trucks).toBe(want.trucks)
      expect(c.haul_km).toBe(want.haul_km)
      for (const k of [
        'load_min',
        'haul_loaded_min',
        'dump_min',
        'return_empty_min',
        'cycle_time_min_no_queue',
      ] as const) {
        expect(Math.abs(c[k] - Number(want[k])), `${fl.id} ${k}`).toBeLessThanOrEqual(0.1 + 1e-9)
      }
      // antri/gantung = selisih dua angka besar: waktu muat front dibulatkan 0,1 mnt menggeser keduanya
      for (const k of [
        'queue_min_per_cycle_est',
        'loader_hang_min_per_truck_cycle_est',
        'ritase_per_truck_per_shift',
      ] as const) {
        expect(Math.abs(c[k] - Number(want[k])), `${fl.id} ${k}`).toBeLessThanOrEqual(0.5 + 1e-9)
      }
      expect(Math.abs(c.match_factor - Number(want.match_factor))).toBeLessThanOrEqual(0.01 + 1e-9)
      // fuel ratio sengaja tidak dibandingkan: angka fleets.json masih memasukkan BBM excavator
      // waktu muat front dibulatkan 0,1 mnt: produktivitas boleh geser sampai 2%
      const rel = (x: number, y: number) => Math.abs(x - y) / Math.max(1, y)
      expect(rel(c.productivity_per_hour, Number(want.productivity_per_hour))).toBeLessThanOrEqual(0.02)
      expect(rel(c.per_shift_est, Number(want.per_shift_est))).toBeLessThanOrEqual(0.02)
      expect(c.unit).toBe(want.unit)
    }
  })

  it('F5 tanpa truk', () => {
    const f5 = fleets.find((f) => f.id === 'F5') as Fl
    const c = calibrate(f5)
    expect(c.match_factor).toBe(0)
    expect(c.productivity_per_hour).toBe(0)
    expect(c.fuel_ratio_est).toBeNull()
    expect(c.ritase_per_truck_per_shift).toBe(0)
    expect(Math.abs(c.cycle_time_min_no_queue - 23.4)).toBeLessThanOrEqual(0.1 + 1e-9)
  })

  it('rute otomatis = rute bawaan', () => {
    const fleetRoutes = routes.filter((r) => r.fleet)
    expect(fleetRoutes).toHaveLength(10)
    for (const r of fleetRoutes) expect(g.shortestEdges(r.from_node, r.to_node)).toEqual(r.edges)
  })

  it('dominantTruckModel', () => {
    const passes = Object.fromEntries(
      [...models.values()].filter((m) => m.passes).map((m) => [m.id, m.passes as Record<string, number>]),
    )
    const payloads = Object.fromEntries(
      [...models.values()].filter((m) => m.payload).map((m) => [m.id, m.payload as Record<string, number>]),
    )
    const pc850 = passes['PC850-8'] as Record<string, number>
    const pc1250 = passes['PC1250-8'] as Record<string, number>
    expect(dominantTruckModel([], pc850, payloads, 'COAL')).toBe('FMX440-8x4')
    expect(dominantTruckModel([], pc850, payloads, 'OB')).toBe('HD465-7R')
    expect(dominantTruckModel(['HD785-7', 'HD465-7R', 'HD465-7R'], pc1250, payloads, 'OB')).toBe('HD465-7R')
    expect(dominantTruckModel([], pc1250, payloads, 'COAL')).toBeNull()
    // fleet front tanpa excavator: model pertama (urut kode) yang punya payload material itu
    expect(dominantTruckModel([], null, payloads, 'COAL')).toBe('FMX440-8x4')
    expect(dominantTruckModel([], null, payloads, 'OB')).toBe('HD465-7R')
  })

  it('kecepatan rencana punya batas bawah 8 dan rute kosong 0 menit', () => {
    const s = models.get('HD785-7')?.speed as TruckSpeedSpec
    expect(planSpeedKmh(s, 20, true)).toBeGreaterThanOrEqual(8)
    expect(travelMinutes([], s, true)).toBe(0)
  })
})

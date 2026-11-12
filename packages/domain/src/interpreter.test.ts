import type { TelemetryV1 } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { LocalProjection } from './geo'
import { GeofenceIndex, type GeofenceInput } from './geofence-index'
import { TelemetryInterpreter, type UnitMeta } from './interpreter'

const proj = new LocalProjection([117.02, -0.62])
const T0 = Date.parse('2026-11-13T00:00:00Z')

function box(
  id: string,
  type: GeofenceInput['type'],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  extra = {},
) {
  const ring = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ].map(([x, y]) => proj.toLonLat(x ?? 0, y ?? 0))
  return {
    id,
    name: id,
    type,
    speedLimitKmh: null,
    materialCode: 'OB',
    loaderUnitId: null,
    nodeId: null,
    isActive: true,
    geometry: { type: 'Polygon' as const, coordinates: [ring] },
    ...extra,
  } satisfies GeofenceInput
}

const W_F = box('GF-LZ-01', 'loading', 0, 0, 100, 100, { loaderUnitId: 'EX-01' })
const D_F = box('GF-DS-LZ-01', 'destination', 0, -30, 100, 0, { parentId: 'GF-LZ-01' })
const W_P = box('GF-DZ-T1', 'dumping', 2000, 0, 2100, 100)
const D_P = box('GF-DS-DZ-T1', 'destination', 2000, -30, 2100, 0, { parentId: 'GF-DZ-T1' })

function setup(inputs: GeofenceInput[] = [W_F, D_F, W_P, D_P]) {
  const index = new GeofenceIndex(proj, inputs)
  const interp = new TelemetryInterpreter(proj, index, [], new Map([['GF-DZ-T1', { x: 2050, y: 50 }]]))
  // excavator di tengah area front
  interp.process(tlm('EX-01', 50, 50, 0, 0), { id: 'EX-01', cls: 'excavator', fleetId: null })
  return interp
}

function tlm(unitId: string, x: number, y: number, speedKmh: number, sec: number): TelemetryV1 {
  const [lon, lat] = proj.toLonLat(x, y)
  return {
    v: 1,
    source: 'sim',
    deviceId: unitId,
    unitId,
    ts: new Date(T0 + sec * 1000).toISOString(),
    lat,
    lon,
    speedKmh,
    headingDeg: 0,
    gpsFix: 'ok',
    ignition: true,
  }
}

const truck = (extra: Partial<UnitMeta> = {}): UnitMeta => ({
  id: 'DT-1',
  cls: 'dump_truck',
  fleetId: 'F1',
  opStatus: 'operating',
  ...extra,
})

describe('TelemetryInterpreter kotak destination', () => {
  it('D dipetakan ke parent: truk kosong berhenti di D front = queue_load, delay D01', () => {
    const interp = setup()
    let r = interp.process(tlm('DT-1', 50, -60, 20, 2), truck())
    for (let s = 4; s <= 20; s += 2) r = interp.process(tlm('DT-1', 50, -15, 0, s), truck())
    expect(r?.activity).toBe('queue_load')
    expect(r?.autoStatus).toEqual({ status: 'delay', reason: 'D01' })
  })

  it('targets fleet lain + jalan = bukan antri', () => {
    const interp = setup()
    const meta = truck({ targets: { loadGeofenceId: 'GF-LZ-X', dumpGeofenceId: null } })
    let r = interp.process(tlm('DT-1', 10, -15, 25, 2), meta)
    for (let s = 4; s <= 10; s += 2) r = interp.process(tlm('DT-1', 10 + (s - 2) * 7, -15, 25, s), meta)
    expect(r?.activity).toBe('travel')
  })

  it('excavator loading hanya kalau truk atLoader', () => {
    const interp = setup()
    let r = null
    for (let s = 2; s <= 20; s += 2) r = interp.process(tlm('DT-1', 92, 92, 0, s), truck())
    expect(r?.activity).toBe('loading')
    const ex = interp.process(tlm('EX-01', 50, 50, 0, 21), { id: 'EX-01', cls: 'excavator', fleetId: null })
    expect(ex?.activity).toBe('idle')
    interp.process(tlm('DT-1', 55, 55, 0, 22), truck())
    const ex2 = interp.process(tlm('EX-01', 50, 50, 0, 23), { id: 'EX-01', cls: 'excavator', fleetId: null })
    expect(ex2?.activity).toBe('loading')
  })

  it('idle tidak dihitung di dalam D', () => {
    // truk kosong diam di D processor (D processor diabaikan saat kosong): bukan antri, tapi bukan idle juga
    const interp = setup()
    let idle = false
    for (let s = 2; s <= 400; s += 2) {
      const r = interp.process(tlm('DT-1', 2050, -15, 0, s), truck())
      if (r?.idle?.kind === 'idle_start') idle = true
      expect(r?.activity).not.toBe('queue_dump')
    }
    expect(idle).toBe(false)
  })

  it('area tanpa D tetap pakai radius antri', () => {
    const interp = setup([W_F, W_P])
    let r = null
    for (let s = 2; s <= 20; s += 2) r = interp.process(tlm('DT-1', 50, -70, 0, s), truck())
    expect(r?.activity).toBe('queue_load')
  })

  it('area dengan D: radius antri tidak dipakai di luar kotak', () => {
    const interp = setup()
    let r = null
    for (let s = 2; s <= 20; s += 2) r = interp.process(tlm('DT-1', 50, -70, 0, s), truck())
    expect(r?.activity).not.toBe('queue_load')
  })
})

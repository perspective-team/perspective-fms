import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TelemetryV1 } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { dist, headingDeg, LocalProjection, SITE_ORIGIN, type XY } from './geo'
import { GeofenceIndex, type GeofenceInput } from './geofence-index'
import { prepareRoads, type RoadSegmentGeo, TelemetryInterpreter, type UnitMeta } from './interpreter'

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

describe('TelemetryInterpreter kelas hauler', () => {
  /** muat diam di samping excavator, angkut, buang, keluar area buang: rit tercatat */
  function trip(cls: UnitMeta['cls']) {
    const interp = setup([W_F, W_P])
    const meta = truck({ cls })
    const records: unknown[] = []
    let s = 0
    const step = (x: number, y: number, kmh: number) => {
      s += 2
      const r = interp.process(tlm('DT-1', x, y, kmh, s), meta)
      if (r?.cycle) records.push(r.cycle)
      return r
    }
    for (let i = 0; i < 50; i++) step(55, 55, 0)
    for (let x = 150; x < 2000; x += 30) step(x, 50, 50)
    for (let i = 0; i < 30; i++) step(2050, 50, 0)
    for (let x = 2150; x < 2400; x += 30) step(x, 50, 40)
    return records
  }

  it('ADT menghasilkan rit yang sama dengan dump truck', () => {
    const dt = trip('dump_truck')
    expect(dt).toHaveLength(1)
    expect(dt[0]).toMatchObject({ status: 'valid', loaderUnitId: 'EX-01' })
    expect(trip('adt')).toEqual(dt)
  })

  it('kelas bukan hauler tidak menghasilkan rit', () => {
    expect(trip('water_truck')).toHaveLength(0)
  })
})

describe('TelemetryInterpreter rambu batas speed', () => {
  const sp = new LocalProjection(SITE_ORIGIN)
  type F = { properties: Record<string, unknown>; geometry: { coordinates: number[][] } }
  const file = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../data/site/road-network.geojson', import.meta.url)), 'utf8'),
  ) as { features: F[] }
  const segs = file.features.map((f) => ({
    id: f.properties.id as string,
    road: f.properties.road as string,
    speedLimitKmh: f.properties.speed_limit_kmh as number,
    widthM: (f.properties.width_m as number | null) ?? null,
    coordinates: f.geometry.coordinates,
  }))
  const roads = prepareRoads(sp, segs)
  const e02 = roads.find((r) => r.id === 'E02') as RoadSegmentGeo
  const cum = [0]
  for (let i = 1; i < e02.pts.length; i++)
    cum.push((cum[i - 1] as number) + dist(e02.pts[i - 1] as XY, e02.pts[i] as XY))
  const lenE02 = cum[cum.length - 1] as number
  /** titik di E02 pada fraksi panjang + heading searah ruas */
  const at = (frac: number) => {
    const d = frac * lenE02
    let i = 1
    while (i < cum.length - 1 && (cum[i] as number) < d) i++
    const a = e02.pts[i - 1] as XY
    const b = e02.pts[i] as XY
    const t = (d - (cum[i - 1] as number)) / ((cum[i] as number) - (cum[i - 1] as number))
    return { xy: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, heading: headingDeg(a, b) }
  }
  const sign = (kmh: number) => ({
    id: 'RS-T1',
    segmentId: 'E02',
    offsetM: lenE02 * 0.5,
    direction: 'forward' as const,
    kmh,
  })
  const make = (geofences: GeofenceInput[] = [], rs = roads) => {
    const it = new TelemetryInterpreter(sp, new GeofenceIndex(sp, geofences), rs, new Map())
    return it
  }

  it('lewat rambu searah: batas rambu, sebelum rambu: batas ruas', () => {
    const interp = make()
    interp.setSpeedSigns([sign(15)])
    const p = at(0.75)
    expect(interp.roadLimit(p.xy, p.heading)).toEqual({ kmh: 15, ref: 'RS-T1', segmentId: 'E02' })
    const q = at(0.25)
    expect(interp.roadLimit(q.xy, q.heading)).toEqual({
      kmh: e02.speedLimitKmh,
      ref: 'E02',
      segmentId: 'E02',
    })
    expect(interp.roadLimit(p.xy)).toEqual({ kmh: e02.speedLimitKmh, ref: 'E02', segmentId: 'E02' })
    const [lon, lat] = sp.toLonLat(p.xy.x, p.xy.y)
    const r = interp.process({ ...tlm('DT-1', 0, 0, 10, 1), lon, lat, headingDeg: p.heading }, truck())
    expect(r?.limitRef).toBe('RS-T1')
    expect(r?.roadId).toBe('E02')
  })

  it('rambu searah tidak berlaku untuk arah balik', () => {
    const interp = make()
    interp.setSpeedSigns([sign(15)])
    const p = at(0.75)
    expect(interp.roadLimit(p.xy, (p.heading + 180) % 360)?.ref).toBe('E02')
  })

  it('rambu menggantikan batas ruas (40 di ruas 30 = 40)', () => {
    const interp = make(
      [],
      roads.map((r) => (r.id === 'E02' ? { ...r, speedLimitKmh: 30 } : r)),
    )
    interp.setSpeedSigns([sign(40)])
    const p = at(0.75)
    expect(interp.roadLimit(p.xy, p.heading)?.kmh).toBe(40)
  })

  it('zona speed lebih ketat menang, overspeed tercatat dengan ref rambu', () => {
    const p = at(0.75)
    const ring = [
      [-30, -30],
      [30, -30],
      [30, 30],
      [-30, 30],
      [-30, -30],
    ].map(([dx, dy]) => sp.toLonLat(p.xy.x + (dx ?? 0), p.xy.y + (dy ?? 0)))
    const zone: GeofenceInput = {
      id: 'GF-SZ-T',
      name: 'zona',
      type: 'speed_zone',
      speedLimitKmh: 10,
      materialCode: null,
      loaderUnitId: null,
      nodeId: null,
      isActive: true,
      geometry: { type: 'Polygon', coordinates: [ring] },
    }
    const withZone = make([zone])
    withZone.setSpeedSigns([sign(15)])
    const [lon, lat] = sp.toLonLat(p.xy.x, p.xy.y)
    const r = withZone.process({ ...tlm('DT-1', 0, 0, 5, 1), lon, lat, headingDeg: p.heading }, truck())
    expect(r?.limitKmh).toBe(10)

    const interp = make()
    interp.setSpeedSigns([sign(15)])
    let ev = null
    for (let s = 0; s <= 31; s++) {
      const q = at(0.6 + s * 0.005)
      const [qlon, qlat] = sp.toLonLat(q.xy.x, q.xy.y)
      const out = interp.process(
        { ...tlm('DT-1', 0, 0, s < 31 ? 25 : 5, s), lon: qlon, lat: qlat, headingDeg: q.heading },
        truck(),
      )
      if (out?.overspeed) ev = out.overspeed
    }
    expect(ev?.zoneRef).toBe('RS-T1')
  })
})

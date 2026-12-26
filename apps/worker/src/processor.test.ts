// Tes Processor tanpa DB: ctx, sql, redis, dan writer di-stub.
import { type Db, insertAlertOnce } from '@fms/db'
import { shiftAt } from '@fms/domain'
import { channelsFor } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { describe, expect, it, vi } from 'vitest'
import type { Ctx } from './context'
import { Dispatch } from './dispatch'
import { type LiveUnit, Processor } from './processor'
import type { DbWriter } from './writer'

vi.mock('@fms/db', async (orig) => ({
  ...(await orig<typeof import('@fms/db')>()),
  insertAlertOnce: vi.fn(async (_sql: unknown, a: { unitId: string }) => ({ id: 1, ...a })),
}))

const TS = Date.parse('2026-11-07T02:00:00.000Z')

function liveUnit(id: string, over: Partial<LiveUnit>): LiveUnit {
  return {
    id,
    lon: 116.85,
    lat: -0.62,
    spd: 0,
    hdg: 0,
    ign: true,
    payload: null,
    fuelLph: null,
    fuelTotal: null,
    hm: null,
    activity: null,
    loaded: false,
    zones: [],
    limit: null,
    ovs: false,
    opStatus: 'operating',
    opReason: null,
    opSource: 'auto',
    status: 'operating',
    reason: null,
    since: TS,
    lastTs: TS,
    lastSavedTs: 0,
    offline: false,
    logShiftKey: '',
    hasOpenLog: false,
    rit: 0,
    ritShiftKey: '',
    idleAlertAt: 0,
    tamperAlertAt: 0,
    totalAtLastRefuel: null,
    lastCycleId: null,
    opSince: TS,
    ...over,
  }
}

function makeProcessor(units: LiveUnit[], interpretation?: Record<string, unknown>, redis = {} as Redis) {
  const ctx = {
    units: new Map(
      units.map((u) => [
        u.id,
        {
          id: u.id,
          cls: 'dump_truck',
          modelId: 'x',
          specs: { tank_l: 760 },
          fleetId: 'F1',
          roster: { A: null, B: null },
        },
      ]),
    ),
    locator: { describe: () => ({ label: 'HR-01 KM 1,0' }) },
    fleets: new Map([['F1', { id: 'F1', loadGeofenceId: 'GF-LZ-01', dumpGeofenceId: 'GF-DZ-T1' }]]),
    interpreter: { process: vi.fn(() => interpretation ?? null) },
  } as unknown as Ctx
  const writer = { enqueue: vi.fn(), addTelemetry: vi.fn(), addFuel: vi.fn() } as unknown as DbWriter
  const p = new Processor(ctx, {} as Db, redis, writer, { channels: channelsFor('bka'), saveIntervalS: 5 })
  p.dispatch = new Dispatch(ctx, {} as Db, writer, vi.fn())
  for (const u of units) p.units.set(u.id, u)
  return p
}

function interpretation(xy: { x: number; y: number }) {
  return {
    ts: TS + 60_000,
    xy,
    stepM: 0,
    entered: [],
    exited: [],
    zones: [],
    activity: 'idle',
    autoStatus: { status: 'operating', reason: null },
    loaded: false,
    limitKmh: null,
    limitRef: null,
    roadId: null,
    cycle: null,
    cycleClose: null,
    overspeed: null,
    overspeedActive: false,
    idle: null,
    fuel: null,
  }
}

const resolved = (unitId: string, n: number) =>
  ({
    type: 'breakdown_updated',
    ts: new Date(TS + n * 1000).toISOString(),
    actor: 'maintenance',
    unitId,
    breakdownId: n,
    status: 'resolved',
  }) as const

describe('Processor: publikasi', () => {
  it('event UI dikirim ke channel site worker', () => {
    const publish = vi.fn(async () => 1)
    const p = makeProcessor([], undefined, { publish } as unknown as Redis)
    p.live = true
    const ev = { type: 'site_changed', data: { kind: 'fleets', id: 'F1' } } as const
    p.publish(ev, 'DT-101')
    expect(publish.mock.calls).toEqual([
      ['bka:ui:events', JSON.stringify(ev)],
      ['bka:ui:unit:DT-101', JSON.stringify(ev)],
    ])
  })
})

describe('Processor: breakdown selesai', () => {
  it('unit bertablet jadi Standby S06, unit tanpa sesi Operasi, unit ditahan (sesi ditutup saat perbaikan selesai) Standby S14', async () => {
    const p = makeProcessor([
      liveUnit('DT-101', { opStatus: 'breakdown', status: 'breakdown', sessionOperatorId: 'OPR-1001' }),
      liveUnit('DT-102', { opStatus: 'breakdown', status: 'breakdown' }),
      liveUnit('DT-103', { opStatus: 'breakdown', status: 'breakdown', noOperator: true }),
    ])
    await p.handleOps(resolved('DT-101', 1))
    await p.handleOps(resolved('DT-102', 2))
    await p.handleOps(resolved('DT-103', 3))
    expect(p.units.get('DT-101')).toMatchObject({ opStatus: 'standby', opReason: 'S06', status: 'standby' })
    expect(p.units.get('DT-102')).toMatchObject({ opStatus: 'operating', opReason: null })
    expect(p.units.get('DT-103')).toMatchObject({ opStatus: 'standby', opReason: 'S14', reason: 'S14' })
  })
})

describe('Processor: tiba di tujuan perintah', () => {
  it('unit yang tiba di tujuan go_to jadi Standby S06 otomatis', () => {
    const p = makeProcessor([liveUnit('DT-103', {})], interpretation({ x: 5, y: 0 }))
    p.dispatch?.trackArrival('DT-103', 9, { x: 0, y: 0 })
    p.handleTelemetry({
      v: 1,
      unitId: 'DT-103',
      ts: new Date(TS + 60_000).toISOString(),
      lon: 116.85,
      lat: -0.62,
      speedKmh: 0,
      headingDeg: 0,
      ignition: true,
    } as never)
    expect(p.units.get('DT-103')).toMatchObject({
      opStatus: 'standby',
      opReason: 'S06',
      opSource: 'auto',
      status: 'standby',
      reason: 'S06',
    })
  })

  it('GPS tanpa fix: posisi terakhir dipakai, sensor lain tetap masuk (#25)', () => {
    const p = makeProcessor([liveUnit('DT-103', {})], interpretation({ x: 5, y: 0 }))
    p.handleTelemetry({
      v: 1,
      unitId: 'DT-103',
      ts: new Date(TS + 60_000).toISOString(),
      lon: 0,
      lat: 0,
      gpsFix: 'none',
      speedKmh: 0,
      headingDeg: 0,
      ignition: false,
      hm: 1234,
    } as never)
    const ctx = (p as unknown as { ctx: Ctx }).ctx
    expect(ctx.interpreter.process).toHaveBeenCalledWith(
      expect.objectContaining({ lon: 116.85, lat: -0.62, ignition: false }),
      expect.anything(),
    )
    expect(p.units.get('DT-103')).toMatchObject({ lon: 116.85, lat: -0.62, hm: 1234, ign: false })
  })

  it('target fleet (area front + processor) dikirim ke interpreter', () => {
    const p = makeProcessor([liveUnit('DT-103', {})], interpretation({ x: 5, y: 0 }))
    p.handleTelemetry({ v: 1, unitId: 'DT-103', ts: new Date(TS + 60_000).toISOString() } as never)
    const ctx = (p as unknown as { ctx: Ctx }).ctx
    expect(ctx.interpreter.process).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ targets: { loadGeofenceId: 'GF-LZ-01', dumpGeofenceId: 'GF-DZ-T1' } }),
    )
  })

  it('titik buang khusus truk (Assign) menggantikan titik buang fleet di interpreter', () => {
    const p = makeProcessor([liveUnit('DT-103', {})], interpretation({ x: 5, y: 0 }))
    const ctx = (p as unknown as { ctx: Ctx }).ctx
    const info = ctx.units.get('DT-103')
    if (info) info.dumpGeofenceId = 'GF-DZ-B1'
    p.handleTelemetry({ v: 1, unitId: 'DT-103', ts: new Date(TS + 60_000).toISOString() } as never)
    expect(ctx.interpreter.process).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ targets: { loadGeofenceId: 'GF-LZ-01', dumpGeofenceId: 'GF-DZ-B1' } }),
    )
  })

  it('muatan truk diteruskan ke dispatch (pemicu Next to dump), juga menurut front saja', () => {
    const interp = interpretation({ x: 5, y: 0 })
    const p = makeProcessor([liveUnit('DT-103', {})], interp)
    const onLoad = vi.spyOn(p.dispatch as Dispatch, 'onLoadState')
    p.handleTelemetry({ v: 1, unitId: 'DT-103', ts: new Date(TS + 60_000).toISOString() } as never)
    interp.loaded = true
    interp.ts = TS + 65_000
    p.handleTelemetry({ v: 1, unitId: 'DT-103', ts: new Date(TS + 65_000).toISOString() } as never)
    const payload = 0
    p.handleTelemetry({ v: 1, unitId: 'DT-103', ts: new Date(TS + 65_000).toISOString(), payload } as never)
    expect(onLoad.mock.calls).toEqual([
      ['DT-103', false, TS + 60_000, false],
      ['DT-103', true, TS + 65_000, true],
      ['DT-103', false, TS + 65_000, true],
    ])
  })
})

describe('Processor: ritase tercatat', () => {
  it.each([
    [undefined, null],
    [0, false],
    [85.2, true],
  ])('muatan %s: dump diperiksa sebelum ritase dihitung, dengan sensor %s', (payload, sensor) => {
    const cycle = {
      status: 'valid',
      suspectReason: null,
      loadGeofenceId: 'GF-LZ-01',
      loaderUnitId: null,
      materialCode: 'OB',
      dumpGeofenceId: 'GF-DZ-T1',
      dumpArriveAt: TS + 30_000,
      dumpEndAt: TS + 60_000,
    }
    const p = makeProcessor([liveUnit('DT-101', {})], { ...interpretation({ x: 5, y: 0 }), cycle })
    const ctx = (p as unknown as { ctx: Ctx }).ctx
    Object.assign(ctx, { materials: new Map(), payloads: [] })
    const calls: unknown[][] = []
    vi.spyOn(p.dispatch as Dispatch, 'onDumped').mockImplementation((...a) => void calls.push(['dump', ...a]))
    vi.spyOn(p.dispatch as Dispatch, 'onCycle').mockImplementation((...a) => void calls.push(['cycle', ...a]))
    p.handleTelemetry({ v: 1, unitId: 'DT-101', ts: new Date(TS + 60_000).toISOString(), payload } as never)
    expect(calls).toEqual([
      ['dump', 'DT-101', cycle, sensor],
      ['cycle', 'DT-101', 'F1', TS + 60_000],
    ])
  })
})

describe('Processor: penanda bermuatan (F-7)', () => {
  const sample = (payload?: number) =>
    ({
      v: 1,
      unitId: 'DT-101',
      ts: new Date(TS + 60_000).toISOString(),
      lon: 116.85,
      lat: -0.62,
      speedKmh: 20,
      headingDeg: 0,
      ignition: true,
      ...(payload === undefined ? {} : { payload }),
    }) as never

  it.each([
    ['payload terisi menimpa geofence kosong', 85.2, false, true],
    ['payload 0 menimpa geofence bermuatan', 0, true, false],
    ['sisa material di bawah 1 tetap kosong', 0.4, true, false],
    ['tanpa payload ikut geofence (bermuatan)', undefined, true, true],
    ['tanpa payload ikut geofence (kosong)', undefined, false, false],
  ])('%s', (_name, payload, geofenceLoaded, expected) => {
    const p = makeProcessor([liveUnit('DT-101', {})], {
      ...interpretation({ x: 5, y: 0 }),
      loaded: geofenceLoaded,
    })
    p.handleTelemetry(sample(payload))
    expect(p.units.get('DT-101')?.loaded).toBe(expected)
  })
})

describe('Processor: keluar area buang masih bermuatan (C-2)', () => {
  it('jadi alert dispatcher sekali (insertAlertOnce), event berulang dalam 10 menit diabaikan', async () => {
    const interp = {
      ...interpretation({ x: 5, y: 0 }),
      loaded: true,
      leftLoaded: { dumpGeofenceId: 'GF-DZ-T1', dumpStartAt: TS + 50_000, exitedAt: TS + 60_000, dwellS: 10 },
    }
    const p = makeProcessor([liveUnit('DT-101', { sessionOperatorId: 'OPR-1001' })], interp)
    const ctx = (p as unknown as { ctx: Ctx }).ctx
    Object.assign(ctx, { geofences: { get: () => ({ name: 'Disposal Timur' }) } })
    const w = (p as unknown as { writer: DbWriter }).writer
    const send = (ts: number) => {
      Object.assign(interp, { ts, leftLoaded: { ...interp.leftLoaded, exitedAt: ts } })
      p.handleTelemetry({ v: 1, unitId: 'DT-101', ts: new Date(ts).toISOString() } as never)
    }
    const alertJobs = () => vi.mocked(w.enqueue).mock.calls.filter(([name]) => name === 'alert')

    send(TS + 60_000)
    send(TS + 180_000) // 2 menit kemudian: masih dalam jeda
    expect(alertJobs()).toHaveLength(1)
    send(TS + 60_000 + 11 * 60_000)
    expect(alertJobs()).toHaveLength(2)

    const [, run] = alertJobs()[0] as [string, (sql: Db) => Promise<void>]
    const insert = vi.mocked(insertAlertOnce)
    await run({} as Db)
    expect(insert).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        type: 'left_dump_loaded',
        severity: 'warning',
        unitId: 'DT-101',
        title: 'DT-101 keluar Disposal Timur masih bermuatan',
        targetRoles: ['dispatcher'],
        createdAt: new Date(TS + 60_000),
        payload: { geofenceId: 'GF-DZ-T1', dwellS: 10, operatorId: 'OPR-1001' },
      }),
    )
  })
})

describe('Processor: event dashcam jadi alert fatigue (D-16)', () => {
  it('drowsy = kritis, fatigue = peringatan, operator login di payload, maks 1 per tingkat per 10 menit', async () => {
    const interp = interpretation({ x: 5, y: 0 })
    const p = makeProcessor([liveUnit('DT-205', { sessionOperatorId: 'OPR-1042' })], interp)
    const w = (p as unknown as { writer: DbWriter }).writer
    const send = (ts: number, dms?: 'drowsy' | 'fatigue') => {
      interp.ts = ts
      p.handleTelemetry({
        v: 1,
        unitId: 'DT-205',
        ts: new Date(ts).toISOString(),
        lon: 116.85,
        lat: -0.62,
        ...(dms ? { dms } : {}),
      } as never)
    }
    const alertJobs = () => vi.mocked(w.enqueue).mock.calls.filter(([name]) => name === 'alert')

    send(TS + 60_000) // tanpa event dashcam
    expect(alertJobs()).toHaveLength(0)
    send(TS + 62_000, 'fatigue')
    send(TS + 64_000, 'fatigue') // masih dalam jeda 10 menit
    send(TS + 66_000, 'drowsy') // tingkat lain tidak tertahan
    expect(alertJobs()).toHaveLength(2)

    const insert = vi.mocked(insertAlertOnce)
    insert.mockClear()
    for (const [, run] of alertJobs() as [string, (sql: Db) => Promise<void>][]) await run({} as Db)
    expect(insert.mock.calls.map(([, a]) => a)).toEqual([
      expect.objectContaining({
        type: 'fatigue',
        severity: 'warning',
        unitId: 'DT-205',
        title: 'Fatigue operator DT-205',
        targetRoles: ['safety', 'dispatcher'],
        createdAt: new Date(TS + 62_000),
        payload: { level: 'fatigue', operatorId: 'OPR-1042' },
      }),
      expect.objectContaining({
        severity: 'critical',
        payload: { level: 'drowsy', operatorId: 'OPR-1042' },
      }),
    ])
  })
})

describe('Processor: ritase truk yang dipindah fleet di tengah siklus', () => {
  it('siklus di loader F1 dibukukan F1 walau fleet unit sudah F2', () => {
    const p = makeProcessor([liveUnit('DT-101', {})])
    // biome-ignore lint/suspicious/noExplicitAny: stub konteks fleet untuk tes
    const ctx = (p as any).ctx as Ctx
    const info = ctx.units.get('DT-101')
    if (info) info.fleetId = 'F2'
    Object.assign(ctx, {
      payloads: [],
      materials: new Map(),
      fleets: new Map([
        [
          'F1',
          { id: 'F1', loaderUnitId: 'EX-01', loadGeofenceId: 'GF-LZ-01', materialCode: 'OB', isActive: true },
        ],
        [
          'F2',
          { id: 'F2', loaderUnitId: 'EX-02', loadGeofenceId: 'GF-LZ-02', materialCode: 'OB', isActive: true },
        ],
      ]),
    })
    const onCycle = vi.spyOn(p.dispatch as Dispatch, 'onCycle')
    const end = TS + 600_000
    // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
    ;(p as any).handleCycle(
      p.units.get('DT-101'),
      {
        status: 'valid',
        loaderUnitId: 'EX-01',
        loadGeofenceId: 'GF-LZ-01',
        materialCode: 'OB',
        dumpEndAt: end,
        loadEndAt: end - 300_000,
      },
      end,
    )
    expect(onCycle).toHaveBeenCalledWith('DT-101', 'F1', end)
  })
})

describe('Processor: jam data mundur', () => {
  it('sampel lebih tua dari interval terbuka (shift sebelumnya) tidak memotong shift ke belakang', () => {
    const since = TS + 12 * 3_600_000 // interval terbuka di shift berikutnya ("masa depan")
    const s = shiftAt(new Date(since))
    const u = liveUnit('DT-101', { since, hasOpenLog: true, logShiftKey: `${s.shiftDate}:${s.code}` })
    const p = makeProcessor([u])
    for (let i = 0; i < 5; i++) {
      // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
      ;(p as any).splitAtShift(u, TS + i * 1000)
    }
    const w = (p as unknown as { writer: DbWriter }).writer
    expect(w.enqueue).not.toHaveBeenCalled()
    expect(u).toMatchObject({ since, logShiftKey: `${s.shiftDate}:${s.code}`, status: 'operating' })
  })

  it('sampel yang benar-benar melewati batas shift tetap memotong', () => {
    const s = shiftAt(new Date(TS))
    const u = liveUnit('DT-101', { hasOpenLog: true, logShiftKey: `${s.shiftDate}:${s.code}` })
    const p = makeProcessor([u])
    // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
    ;(p as any).splitAtShift(u, s.end.getTime() + 1000)
    const w = (p as unknown as { writer: DbWriter }).writer
    expect(w.enqueue).toHaveBeenCalledTimes(1)
    expect(u.since).toBe(s.end.getTime())
  })

  it('potongan ganti shift saat Operasi tercatat auto, bukan tombol operator', () => {
    const s = shiftAt(new Date(TS))
    const u = liveUnit('DT-101', {
      hasOpenLog: true,
      logShiftKey: `${s.shiftDate}:${s.code}`,
      opSource: 'tablet',
    })
    const p = makeProcessor([u])
    // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
    const transition = vi.spyOn(p as any, 'transition')
    // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
    ;(p as any).splitAtShift(u, s.end.getTime() + 1000)
    expect(transition.mock.calls[0]?.at(-1)).toBe('auto')
  })
})

describe('Processor.liteUnits', () => {
  it('mengirim alasan status (rs), null kalau tidak ada', () => {
    const p = makeProcessor([
      liveUnit('DT-101', { status: 'standby', reason: 'S06', opStatus: 'standby', opReason: 'S06' }),
      liveUnit('DT-102', { status: 'operating', reason: null }),
    ])
    const lite = p.liteUnits('2026-11-11:DS')
    const a = lite.find((u) => u.id === 'DT-101')
    const b = lite.find((u) => u.id === 'DT-102')
    expect(a?.rs).toBe('S06')
    expect(b?.rs).toBeNull()
    expect(b && 'rs' in b).toBe(true)
  })

  it('mengirim rit shift berjalan, 0 kalau rit milik shift lain', () => {
    const p = makeProcessor([
      liveUnit('DT-101', { rit: 4, ritShiftKey: '2026-11-11:DS' }),
      liveUnit('DT-102', { rit: 7, ritShiftKey: '2026-11-10:NS' }),
    ])
    const lite = p.liteUnits('2026-11-11:DS')
    expect(lite.find((u) => u.id === 'DT-101')?.rit).toBe(4)
    expect(lite.find((u) => u.id === 'DT-102')?.rit).toBe(0)
  })

  it('level BBM: tidak ada tanpa bacaan sensor, lalu % bulat + liter dari kapasitas master (760 L)', () => {
    const p = makeProcessor([liveUnit('DT-101', {})], interpretation({ x: 5, y: 0 }))
    expect(p.liteUnits('2026-11-11:DS')[0]).not.toHaveProperty('fuel')
    p.handleTelemetry({
      v: 1,
      unitId: 'DT-101',
      ts: new Date(TS + 60_000).toISOString(),
      lon: 116.85,
      lat: -0.62,
      speedKmh: 20,
      headingDeg: 0,
      ignition: true,
      fuelLevelL: 471.3,
    } as never)
    expect(p.liteUnits('2026-11-11:DS')[0]).toMatchObject({ fuel: 62, fuelL: 471, hm: null, payload: null })
  })
})

describe('Processor: kiriman tertunda tablet', () => {
  const set = (s: number, reasonCode: string, over: Record<string, unknown>) =>
    ({
      type: 'status_set',
      ts: new Date(TS + s * 1000).toISOString(),
      actor: 'x',
      unitId: 'DT-103',
      status: 'standby',
      reasonCode,
      source: 'tablet',
      ...over,
    }) as never

  it('tidak menimpa status control room yang lebih baru, tapi berlaku kalau memang lebih baru', async () => {
    const p = makeProcessor([liveUnit('DT-103', {})])
    await p.handleOps(set(60, 'S02', { source: 'dispatcher' }))
    await p.handleOps(set(30, 'S01', { queued: true }))
    expect(p.units.get('DT-103')?.opReason).toBe('S02')
    await p.handleOps(set(90, 'S03', { queued: true }))
    expect(p.units.get('DT-103')?.opReason).toBe('S03')
  })

  it('tidak menimpa status sesudah control room menyelesaikan breakdown', async () => {
    const p = makeProcessor([
      liveUnit('DT-103', { opStatus: 'breakdown', status: 'breakdown', sessionOperatorId: 'OPR-1001' }),
    ])
    const done = resolved('DT-103', 1) as { ts: string }
    await p.handleOps(done as never)
    await p.handleOps(set(0, 'S01', { ts: new Date(Date.parse(done.ts) - 1000).toISOString(), queued: true }))
    expect(p.units.get('DT-103')?.opReason).toBe('S06')
  })
})

describe('Processor: perubahan dari control room', () => {
  const drive = (p: Processor, s: number, speedKmh: number, hm?: number) =>
    p.handleTelemetry({
      v: 1,
      unitId: 'DT-103',
      ts: new Date(TS + s * 1000).toISOString(),
      lon: 116.85,
      lat: -0.62,
      speedKmh,
      headingDeg: 0,
      ignition: true,
      hm,
    } as never)
  const standbyAlerts = (p: Processor) =>
    vi
      .mocked((p as unknown as { writer: DbWriter }).writer.enqueue)
      .mock.calls.filter(([name]) => name === 'alert').length

  it('koreksi HM dari control room ditambahkan ke HM alat', () => {
    const p = makeProcessor([liveUnit('DT-103', {})], interpretation({ x: 5, y: 0 }))
    const info = (p as unknown as { ctx: Ctx }).ctx.units.get('DT-103')
    if (info) info.hmOffset = 19.6
    drive(p, 60, 0, 100.4)
    expect(p.units.get('DT-103')?.hm).toBeCloseTo(120)
  })

  it('Standby dari control room tapi unit jalan lebih dari 1 menit: satu alert, status tetap Standby', () => {
    const unit = liveUnit('DT-103', { opStatus: 'standby', opReason: 'S06', opSource: 'dispatcher' })
    const interp = interpretation({ x: 5, y: 0 })
    const p = makeProcessor([unit], interp)
    const at = (s: number, v: number) => {
      interp.ts = TS + s * 1000
      drive(p, s, v)
    }
    at(10, 20)
    at(50, 0) // berhenti: hitungan mulai lagi
    at(60, 20)
    at(110, 20)
    expect(standbyAlerts(p)).toBe(0)
    at(125, 20)
    at(200, 20)
    expect(standbyAlerts(p)).toBe(1)
    expect(p.units.get('DT-103')?.status).toBe('standby')
  })
})

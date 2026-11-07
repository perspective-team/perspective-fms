// Tes Processor tanpa DB: ctx, sql, redis, dan writer di-stub.
import type { Db } from '@fms/db'
import type { Redis } from '@fms/shared/redis'
import { describe, expect, it } from 'vitest'
import type { Ctx } from './context'
import { type LiveUnit, Processor } from './processor'
import type { DbWriter } from './writer'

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

function makeProcessor(units: LiveUnit[]) {
  const ctx = {
    units: new Map(units.map((u) => [u.id, { id: u.id, cls: 'dump_truck', modelId: 'x', fleetId: 'F1' }])),
    locator: { describe: () => ({ label: 'HR-01 KM 1,0' }) },
  } as unknown as Ctx
  const p = new Processor(ctx, {} as Db, {} as Redis, {} as DbWriter, { saveIntervalS: 5 })
  for (const u of units) p.units.set(u.id, u)
  return p
}

describe('Processor.liteUnits', () => {
  it('mengirim alasan status (rs), null kalau tidak ada', () => {
    const p = makeProcessor([
      liveUnit('DT-101', { status: 'standby', reason: 'S06', opStatus: 'standby', opReason: 'S06' }),
      liveUnit('DT-102', { status: 'operating', reason: null }),
    ])
    const lite = p.liteUnits()
    const a = lite.find((u) => u.id === 'DT-101')
    const b = lite.find((u) => u.id === 'DT-102')
    expect(a?.rs).toBe('S06')
    expect(b?.rs).toBeNull()
    expect(b && 'rs' in b).toBe(true)
  })
})
